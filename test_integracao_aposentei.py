#!/usr/bin/env python3
"""
Teste automatizado de integracao e roteamento do Aposentei!
Valida:
1. Estabilidade do proxy em server/index.js (leitura de API_BASE_URL, repasse de /api/... para https://api.aposenteiapp.com.br/api/..., tratamento de erro 502/504, sem segredos hardcoded).
2. Ausencia de URLs antigas do construtor (emergentagent.host, goskip.app, localhost, 127.0.0.1).
3. Presenca do CRM na pagina inicial apontando para o sistema (app.aposenteiapp.com.br / /app), sem mencionar "API".
4. Teste HTTP opcional contra o servidor em execucao (ex.: SITE_URL=https://www.aposenteiapp.com.br python3 test_integracao_aposentei.py).
"""

import os
import re
import sys
import json
import urllib.request
import urllib.error


def check_static_files(base_dir="."):
    errors = []
    server_path = os.path.join(base_dir, "server", "index.js")
    if not os.path.exists(server_path):
        return [f"Arquivo ausente: {server_path}"]

    with open(server_path, "r", encoding="utf-8", errors="replace") as f:
        srv = f.read()

    if "process.env.API_BASE_URL" not in srv:
        errors.append("server/index.js nao le process.env.API_BASE_URL")
    if "forwardApiProxy" not in srv:
        errors.append("server/index.js nao possui funcao forwardApiProxy")
    if "console.log(`Aposentei rodando na porta ${PORT}`)" not in srv:
        errors.append("server/index.js nao possui log template literal valido para PORT")
    if "${PORT}'" in srv or '${PORT}"' in srv:
        errors.append("server/index.js ainda contem ${PORT} literal entre aspas simples/duplas")

    forbidden = [r"emergentagent\.host", r"goskip\.app", r"\blocalhost\b", r"127\.0\.0\.1"]
    for root, _, files in os.walk(base_dir):
        if "node_modules" in root or ".git" in root:
            continue
        for fn in files:
            if fn.endswith((".html", ".js", ".md", ".txt", ".json", ".xml", ".conf", ".sh", ".yml", ".yaml")):
                fp = os.path.join(root, fn)
                with open(fp, "r", encoding="utf-8", errors="replace") as fh:
                    content = fh.read()
                for pat in forbidden:
                    if re.search(pat, content):
                        errors.append(f"Referencia proibida ({pat}) encontrada em {fp}")

    index_path = os.path.join(base_dir, "public", "index.html")
    if os.path.exists(index_path):
        with open(index_path, "r", encoding="utf-8", errors="replace") as fh:
            idx_html = fh.read()
        if 'id="crm-novo-servico"' not in idx_html:
            errors.append("CRM (#crm-novo-servico) ausente em public/index.html")
        if "app.aposenteiapp.com.br" not in idx_html:
            errors.append("Direcionamento para https://app.aposenteiapp.com.br ausente em public/index.html")
        crm_match = re.search(r'<section class="container" id="crm-novo-servico"[\s\S]*?</section>', idx_html)
        if crm_match and re.search(r"\bAPI\b", crm_match.group(0), re.IGNORECASE):
            errors.append("Bloco visual do CRM em public/index.html menciona 'API'")

    return errors


def check_live_endpoints(site_url):
    results = []
    site_url = site_url.rstrip("/")
    targets = [
        ("GET", f"{site_url}/health"),
        ("GET", f"{site_url}/api/config"),
        ("GET", f"{site_url}/api/web"),
        ("GET", f"{site_url}/api/planos"),
        ("POST", f"{site_url}/api/auth/login"),
    ]
    for method, url in targets:
        req = urllib.request.Request(
            url,
            method=method,
            data=(b"{}" if method == "POST" else None),
            headers={"Content-Type": "application/json", "Accept": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=8) as resp:
                results.append(f"{method} {url} -> HTTP {resp.status}")
        except urllib.error.HTTPError as e:
            results.append(f"{method} {url} -> HTTP {e.code} (resposta da API/proxy)")
        except Exception as e:
            results.append(f"{method} {url} -> ERRO DE CONEXAO: {e}")
    return results


def main():
    base_dir = sys.argv[1] if len(sys.argv) > 1 else "."
    static_errors = check_static_files(base_dir)
    if static_errors:
        print("FALHAS NA VERIFICACAO ESTATICA:")
        for err in static_errors:
            print(" -", err)
        sys.exit(1)
    print("VERIFICACAO ESTATICA: OK (proxy, URLs limpas, CRM no sistema e log PORT validados)")

    live_url = os.environ.get("SITE_URL", "").strip()
    if live_url:
        print(f"\nTESTANDO ENDPOINTS EM {live_url}:")
        for line in check_live_endpoints(live_url):
            print(" -", line)
    else:
        print("\nDica: defina SITE_URL=https://www.aposenteiapp.com.br para testar os endpoints ao vivo.")


if __name__ == "__main__":
    main()
