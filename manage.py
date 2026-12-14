import argparse

import uvicorn


def main() -> None:
    parser = argparse.ArgumentParser(description="Bluebird Currency development server")
    commands = parser.add_subparsers(dest="command", required=True)
    runserver = commands.add_parser("runserver", help="Run the local web server")
    runserver.add_argument("addrport", nargs="?", default="127.0.0.1:8000")
    runserver.add_argument("--noreload", action="store_true", help="Disable automatic reload")
    args = parser.parse_args()

    host, separator, port_value = args.addrport.rpartition(":")
    if not separator:
        host, port_value = "127.0.0.1", args.addrport
    host = host.strip("[]") or "127.0.0.1"
    try:
        port = int(port_value)
        if not 0 <= port <= 65535:
            raise ValueError
    except ValueError:
        parser.error("port must be a number between 0 and 65535")

    uvicorn.run("backend.main:app", host=host, port=port, reload=not args.noreload)


if __name__ == "__main__":
    main()