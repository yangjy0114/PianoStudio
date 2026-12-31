"""Install only the pinned score renderer. No pip dependencies."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from tarfile import open as archive
from urllib.request import urlopen

TARGET = Path(__file__).resolve().parent / "lib/verovio-toolkit-wasm.js"
DIGEST = "61e7d529d712028ae5e459cecf66567cf048fa48896ab1cc6fafcb47f1a8e040"


def install():
    if TARGET.exists() and sha256(TARGET.read_bytes()).hexdigest() == DIGEST:
        return
    url = "https://registry.npmjs.org/verovio/-/verovio-5.5.0.tgz"
    with urlopen(url, timeout=60) as response:
        with archive(fileobj=BytesIO(response.read()), mode="r:gz") as package:
            data = package.extractfile("package/dist/" + TARGET.name).read()
    if sha256(data).hexdigest() != DIGEST:
        raise SystemExit("Verovio checksum mismatch")
    TARGET.write_bytes(data)


if __name__ == "__main__":
    install()
    print("Verovio ready. Open PianoStudio.html.")

