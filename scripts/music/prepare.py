"""Prepara la música del juego: un tema por archivo + public/music/tracks.json.

Toma un audio largo dividido en capítulos (por ejemplo, un video de YouTube con
la lista de temas en la descripción), corta cada capítulo, lo codifica en AAC,
mide su sonoridad (LUFS) y escribe la lista que lee el juego. El juego normaliza
cada tema con ese valor, así todos suenan al mismo nivel de fondo.

Nombres: "Artista - Tema (feat. X)" queda como título "Tema" y autor "Artista";
se saca lo que va entre paréntesis y lo que va después de "ft."/"feat.".

Uso (con yt-dlp e imageio-ffmpeg instalados: pip install yt-dlp imageio-ffmpeg):
    python scripts/music/prepare.py --url "https://www.youtube.com/watch?v=..."
    python scripts/music/prepare.py --input mix.m4a --chapters chapters.json

Opciones: --out public/music  --bitrate 96k  --include-nightcore
"""

import argparse
import json
import re
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path


def ffmpeg_exe():
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        return "ffmpeg"


def clean_name(chapter):
    """'Artista - Tema (feat. X) ...' -> ('Tema', 'Artista')."""
    s = chapter.strip()
    s = re.sub(r"^nightcore\s*-\s*", "", s, flags=re.I)  # versión, no parte del nombre
    artist, sep, title = s.partition(" - ")
    if not sep:
        artist, title = "", s
    # Todo lo que viene después de ft./feat. (con o sin paréntesis) queda afuera.
    title = re.split(r"\s*\(?\b(?:ft|feat)\b\.?\s", title, maxsplit=1, flags=re.I)[0]
    title = re.sub(r"\s*\([^)]*\)", "", title)
    title = title.replace("¿", "?").strip(" -")
    artist = re.split(r"\s*\(?\b(?:ft|feat)\b\.?\s", artist, maxsplit=1, flags=re.I)[0]
    artist = re.sub(r"\s*\([^)]*\)", "", artist).strip(" -")
    return title, artist


def slug(text):
    t = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", t.lower()).strip("-")[:40] or "track"


def loudness(ff, path):
    """Sonoridad integrada (LUFS) con el filtro ebur128 de ffmpeg."""
    out = subprocess.run([ff, "-hide_banner", "-nostats", "-i", str(path), "-af", "ebur128=framelog=quiet", "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    found = re.findall(r"I:\s*(-?\d+(?:\.\d+)?)\s*LUFS", out.stderr)
    return float(found[-1]) if found else -14.0


def download(url, workdir):
    """Baja el audio y los capítulos con yt-dlp."""
    import yt_dlp

    opts = {
        "format": "bestaudio/best",
        "outtmpl": str(Path(workdir) / "source.%(ext)s"),
        "quiet": True,
        "noplaylist": True,
        "js_runtimes": {"node": {}},
    }
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=True)
        path = Path(ydl.prepare_filename(info))
    return path, info.get("chapters") or [], info.get("duration")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url")
    ap.add_argument("--input")
    ap.add_argument("--chapters", help="JSON con [{start_time, end_time, title}] (si se usa --input)")
    ap.add_argument("--out", default="public/music")
    ap.add_argument("--bitrate", default="96k")
    ap.add_argument("--include-nightcore", action="store_true")
    args = ap.parse_args()
    if not args.url and not args.input:
        ap.error("hace falta --url o --input")

    ff = ffmpeg_exe()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as work:
        if args.url:
            src, chapters, duration = download(args.url, work)
        else:
            src = Path(args.input)
            chapters = json.loads(Path(args.chapters).read_text(encoding="utf-8"))
            duration = None
        if not chapters:
            sys.exit("El audio no tiene capítulos: no se puede separar por tema.")

        tracks = []
        for i, ch in enumerate(chapters, 1):
            name = ch["title"]
            if not args.include_nightcore and name.lower().startswith("nightcore"):
                continue
            title, artist = clean_name(name)
            start = float(ch["start_time"])
            end = float(ch.get("end_time") or duration or start + 240)
            length = end - start
            file = out / f"{i:02d}-{slug(artist + ' ' + title)}.m4a"
            fade = f"afade=t=in:st=0:d=0.6,afade=t=out:st={max(0.0, length - 1.6):.2f}:d=1.6"
            subprocess.run([ff, "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{start:.3f}", "-to", f"{end:.3f}", "-i", str(src), "-vn", "-af", fade, "-c:a", "aac", "-b:a", args.bitrate, "-movflags", "+faststart", str(file)], check=True)
            lufs = loudness(ff, file)
            tracks.append({"file": f"/music/{file.name}", "title": title, "artist": artist, "lufs": round(lufs, 1)})
            print(f"{i:02d}  {title} - {artist}  ({lufs:.1f} LUFS)")

    (out / "tracks.json").write_text(json.dumps(tracks, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"\n{len(tracks)} temas en {out}")


if __name__ == "__main__":
    main()
