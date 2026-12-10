#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
cookie - ponto de entrada único da linguagem CookieScript.

    cookie run arquivo.cookiescript     roda o arquivo (detecta sozinho o estilo)
    cookie ide                          abre a IDE web com chat (localhost:8080)
    cookie doctor                       confere o que está instalado
    cookie init [arquivo]               cria um exemplo pra começar
"""
import argparse, io, os, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

# Lista única de dependências externas do runtime híbrido. instalar.py usa a mesma lista
# pra saber o que instalar, então nunca ficam dessincronizadas.
CHECAGENS = [("Node.js", "node", "back/front em JS"),
             ("g++", "g++", "bloco nativo em C++"),
             ("gcc", "gcc", "bloco nativo em Assembly"),
             ("Go", "go", "bloco back em Go"),
             ("rustc", "rustc", "bloco nativo em Rust")]

EXEMPLO_CLASSICO = '''// Exemplo clássico de CookieScript: comandos linha a linha.
filesystem.escrever_arquivo(caminho="ola.txt", conteudo="CookieScript rodou!")
hash = crypto.hash_sha256(dados="cookiescript")
filesystem.escrever_arquivo(caminho="hash.txt", conteudo=hash)
'''

EXEMPLO_HIBRIDO = '''// Exemplo híbrido: a IA (DeepSeek local) traduz cada bloco.
app "Ola Cookie"
porta 3000

nativo "soma" { imprima a soma dos números de 1 a 100 }

back "api" {
  servidor com a rota GET /api/ola que devolve {"msg": "Olá do backend!"}
  e a rota GET /api/soma que roda o binário nativo "soma" e devolve a saída
}

front "tela" {
  página bonita com um botão "Falar com o backend"
  que chama /api/ola e /api/soma e mostra as respostas
}
'''


def _eh_hibrido(src: str) -> bool:
    from cookie_hybrid import tem_blocos_hibridos
    return tem_blocos_hibridos(src)


def cmd_run(args):
    path = Path(args.arquivo)
    if not path.exists():
        print(f"❌ arquivo não encontrado: {path}")
        return 1
    src = path.read_text(encoding="utf-8")
    if _eh_hibrido(src):
        from cookie_hybrid import run_arquivo, HybridError
        try:
            run_arquivo(path, no_ai=args.sem_ia)
            return 0
        except HybridError as e:
            print(f"❌ {e}")
            return 1
        except KeyboardInterrupt:
            return 0
    else:
        from cookiescript_vm import CookieScriptVM, CookieScriptError
        vm = CookieScriptVM()
        try:
            vm.executar(src)
            return 0
        except CookieScriptError as e:
            print(f"❌ {path.name}, {e}")
            return 1
        except Exception as e:
            print(f"❌ erro ao executar '{path.name}': {e}")
            return 1


def cmd_build(args):
    from cookie_hybrid import build_arquivo, HybridError
    try:
        for nome, lang, caminho in build_arquivo(args.arquivo, no_ai=args.sem_ia):
            print(f"  {nome:12} {lang:7} -> {caminho}")
        return 0
    except HybridError as e:
        print(f"❌ {e}")
        return 1


def cmd_ide(args):
    os.chdir(HERE)
    os.environ.setdefault("PORT", str(args.porta))
    import cookie_ide_app
    cookie_ide_app.main() if hasattr(cookie_ide_app, "main") else None


def cmd_doctor(args):
    import platform, shutil, subprocess
    print(f"CookieScript  |  {platform.system()}\n")
    ok = True
    checagens = [("Python", sys.executable, "VM e backend")] + CHECAGENS
    for label, exe, why in checagens:
        found = shutil.which(exe) or (exe if os.path.exists(exe) else None)
        print(f"  {'OK   ' if found else 'FALTA'}  {label:8} ({why})  {found or ''}")
        ok &= bool(found)
    try:
        import torch, transformers  # noqa
        from cookie_ai import _local_ai_enabled, CookieAIGenerator
        estado = "ligada" if _local_ai_enabled() else "desligada (DISABLE_LOCAL_AI=1)"
        print(f"  OK     IA local (DeepSeek): {estado}, modelo {CookieAIGenerator.DEEPSEEK_MODEL}")
    except ImportError:
        print("  FALTA  IA local: rode `pip install -r requirements.txt` (baixa torch/transformers)")
        ok = False
    print("\nReact e HTML no modo híbrido rodam no navegador (CDN: precisa de internet).")
    return 0 if ok else 1


def cmd_init(args):
    destino = Path(args.arquivo)
    if destino.exists() and not args.forcar:
        print(f"já existe: {destino} (use --forcar para sobrescrever)")
        return 1
    conteudo = EXEMPLO_HIBRIDO if args.hibrido else EXEMPLO_CLASSICO
    destino.write_text(conteudo, encoding="utf-8")
    print(f"criado {destino}  ->  cookie run {destino}")
    return 0


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(prog="cookie", description="CookieScript - linguagem híbrida")
    sub = ap.add_subparsers(dest="cmd")

    r = sub.add_parser("run", help="roda um arquivo .cookiescript (clássico ou híbrido)")
    r.add_argument("arquivo")
    r.add_argument("--sem-ia", action="store_true", help="recusa traduzir blocos híbridos sem IA")
    r.set_defaults(func=cmd_run)

    b = sub.add_parser("build", help="só traduz/compila os blocos híbridos (não executa) pra revisar antes")
    b.add_argument("arquivo")
    b.add_argument("--sem-ia", action="store_true")
    b.set_defaults(func=cmd_build)

    i = sub.add_parser("ide", help="abre a IDE web (chat + editor) em localhost")
    i.add_argument("--porta", type=int, default=8080)
    i.set_defaults(func=cmd_ide)

    d = sub.add_parser("doctor", help="confere o que está instalado")
    d.set_defaults(func=cmd_doctor)

    n = sub.add_parser("init", help="cria um arquivo de exemplo")
    n.add_argument("arquivo", nargs="?", default="ola.cookiescript")
    n.add_argument("--hibrido", action="store_true", help="exemplo com front/back/nativo")
    n.add_argument("--forcar", action="store_true")
    n.set_defaults(func=cmd_init)

    a = ap.parse_args(argv)
    if not getattr(a, "cmd", None):
        ap.print_help()
        return 0
    return a.func(a)


if __name__ == "__main__":
    sys.exit(main())
