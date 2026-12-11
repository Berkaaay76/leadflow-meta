"""Baut das Stylesheet mit dem Tailwind-CLI (eigenständige Binärdatei, kein Node nötig).

python manage.py tailwind          # einmalig, minifiziert
python manage.py tailwind --watch  # bei jeder Änderung an Templates neu bauen
"""

from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

TAILWIND_VERSION = "v4.3.5"
APP_DIR = Path(__file__).resolve().parents[2]
SOURCE = APP_DIR / "assets" / "app.css"
TARGET = APP_DIR / "static" / "dashboard" / "app.css"


class Command(BaseCommand):
    help = "Baut dashboard/static/dashboard/app.css mit Tailwind CSS."

    def add_arguments(self, parser):
        parser.add_argument("--watch", action="store_true", help="bei Änderungen neu bauen")

    def handle(self, *args, watch: bool, **options):
        try:
            import pytailwindcss
        except ImportError as error:
            raise CommandError("pytailwindcss fehlt – „uv sync“ installiert es.") from error

        args = ["-i", str(SOURCE), "-o", str(TARGET), "--watch" if watch else "--minify"]
        result = pytailwindcss.run(
            args,
            cwd=APP_DIR / "assets",
            version=TAILWIND_VERSION,
            auto_install=True,
            live_output=True,
        )
        if result.returncode != 0:
            raise CommandError("Tailwind-Build fehlgeschlagen")
