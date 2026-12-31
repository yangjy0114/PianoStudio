"""Optional local-only launcher for browsers that restrict Web MIDI on file://.

No installation, cloud networking, uploads, device operations, or firewall changes.
A per-run random URL protects the local score; allowlisted static reads only.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from secrets import token_urlsafe
from threading import Timer
from time import monotonic
import argparse
import webbrowser

ROOT=Path(__file__).resolve().parent
ASSETS={'PianoStudio.html':'text/html; charset=utf-8'}
for name in ('verovio-toolkit-wasm.js','parser.js','piano-bank.js','engine_v2.js','score-ui.js','practice.js','practice-ui.js'):
    ASSETS['lib/'+name]='text/javascript; charset=utf-8'
ARGS=argparse.ArgumentParser()
ARGS.add_argument('--test-only', action='store_true',help='Do not open browser; allow port 0')
ARGS.add_argument('--port',type=int,default=17826)
ARGS.add_argument('--idle-minutes',type=int,default=90)
class Server(ThreadingHTTPServer):
    daemon_threads=True
    def get_request(self):
        client,addr=super().get_request()
        client.settimeout(8)
        return client,addr
class Handler(BaseHTTPRequestHandler):
    server_version='PianoKeysLocal'
    def log_message(self,*ignore): pass
    def do_HEAD(self): self.view(False)
    def do_GET(self): self.view(True)
    def view(self,body):
        server=self.server
        if self.headers.get('Host','')!=server.localhost:
            self.send_error(400); return
        parsed=urlsplit(self.path)
        if parsed.scheme or parsed.netloc or parsed.query or not parsed.path.startswith(server.prefix):
            self.send_error(404); return
        rel=parsed.path[len(server.prefix):]
        if rel not in server.plain:
            self.send_error(404); return
        data=server.plain[rel]
        server.used=monotonic()
        self.send_response(200)
        self.send_header('Content-Type',ASSETS[rel])
        self.send_header('Content-Length',str(len(data)))
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('Cross-Origin-Opener-Policy','same-origin')
        self.send_header('Permissions-Policy','midi=(self), microphone=(), camera=()')
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        if body:
            try:self.wfile.write(data)
            except (BrokenPipeError,ConnectionResetError,TimeoutError):pass
def main():
    args=ARGS.parse_args()
    if args.port==0 and not args.test_only:ARGS.error('Only automated local tests can use port 0 directly')
    if args.idle_minutes<1 or args.idle_minutes>720:ARGS.error('idle interval out of range')
    plain={}
    for rel in ASSETS:
        path=(ROOT/rel).resolve(strict=True)
        if ROOT not in path.parents or not path.is_file():raise SystemExit('Release file missing or outside application directory.')
        plain[rel]=path.read_bytes()
    try:server=Server(('127.0.0.1',args.port),Handler)
    except OSError:server=Server(('127.0.0.1',0),Handler)
    with server:
        server.plain=plain
        server.localhost=f'127.0.0.1:{server.server_port}'
        server.prefix='/'+token_urlsafe(20)+'/'
        server.used=monotonic()
        server.timeout=1
        url='http://'+server.localhost+server.prefix+'PianoStudio.html'
        print(url,flush=True)
        if not args.test_only:
            print('Keep this window open while practicing. Close it when done.',flush=True)
            Timer(.2,lambda:webbrowser.open(url)).start()
        try:
            while monotonic()-server.used<args.idle_minutes*60:server.handle_request()
        except KeyboardInterrupt:pass
if __name__=='__main__':main()
