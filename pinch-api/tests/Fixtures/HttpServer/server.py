import base64
import gzip
import json
import ssl
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, parse_qs

metrics = {}
metrics_lock = threading.Lock()

class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *args): pass
    def do_HEAD(self): self.respond()
    def do_GET(self): self.respond()
    def do_POST(self): self.respond()
    def do_PUT(self): self.respond()
    def do_PATCH(self): self.respond()
    def do_DELETE(self): self.respond()
    def do_OPTIONS(self): self.respond()
    def respond(self):
        query = parse_qs(urlsplit(self.path).query)
        track = query.get('track', [None])[0]
        if track:
            with metrics_lock:
                entry = metrics.setdefault(track, {'count': 0, 'active': 0, 'peak': 0, 'paths': []})
                entry['count'] += 1
                entry['active'] += 1
                entry['peak'] = max(entry['peak'], entry['active'])
                entry['paths'].append(self.path)
        try: self.run_response()
        except (BrokenPipeError, ConnectionResetError, ssl.SSLError): pass
        finally:
            if track:
                with metrics_lock: metrics[track]['active'] -= 1
    def run_response(self):
        parts = urlsplit(self.path)
        query = parse_qs(parts.query)
        path = parts.path
        if path == '/metrics':
            with metrics_lock: payload = json.dumps(metrics.get(query.get('id', [''])[0], {'count': 0, 'active': 0, 'peak': 0, 'paths': []})).encode()
            self.send_response(200)
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        body = self.rfile.read(int(self.headers.get('Content-Length', '0')))
        if path == '/slow': time.sleep(0.35)
        if path == '/load-slow': time.sleep(2)
        if path == '/close':
            self.close_connection = True
            self.connection.shutdown(2)
            self.connection.close()
            return
        if path.startswith('/redirect/'):
            self.send_response(int(path.rsplit('/', 1)[1]))
            self.send_header('Location', query.get('to', ['/echo'])[0])
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        if path in ['/headers', '/header-count']:
            self.send_response(200)
            for i in range(110 if path == '/header-count' else 80): self.send_header('X-Fill-'+str(i), 'x' if path == '/header-count' else 'x'*1024)
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        if path in ['/chunked', '/overflow', '/trailer-overflow']:
            self.send_response(200)
            self.send_header('Transfer-Encoding', 'chunked')
            self.end_headers()
            count = 700 if path == '/overflow' else 3
            for i in range(count):
                chunk = b'a'*16384 if path == '/overflow' else b'hello chunk\n'
                self.wfile.write(('%x\r\n' % len(chunk)).encode()+chunk+b'\r\n')
                self.wfile.flush()
            self.wfile.write(b'0\r\n')
            if path == '/trailer-overflow':
                for i in range(80): self.wfile.write(b'X-Trailer: '+b'x'*1024+b'\r\n')
            self.wfile.write(b'\r\n')
            self.wfile.flush()
            return
        payload = json.dumps({'method': self.command, 'path': self.path,
            'headers': {name.lower(): self.headers.get_all(name) for name in self.headers.keys()},
            'body': body.decode('utf-8', errors='replace'), 'body_base64': base64.b64encode(body).decode()}).encode()
        status = int(path.split('/')[-1]) if path.startswith('/status/') else 200
        if path == '/binary': payload = b'\x00\xff\x80binary'
        if path == '/artifact': payload = b'z'*(300*1024)
        if path == '/gzip': payload = gzip.compress(b'compressed payload')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(payload)))
        if path == '/gzip': self.send_header('Content-Encoding', 'gzip')
        self.send_header('Set-Cookie', 'one=1')
        self.send_header('Set-Cookie', 'two=2')
        self.end_headers()
        if self.command != 'HEAD': self.wfile.write(payload)

http = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
https = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain(sys.argv[1], sys.argv[2])
https.socket = context.wrap_socket(https.socket, server_side=True)
threading.Thread(target=http.serve_forever, daemon=True).start()
threading.Thread(target=https.serve_forever, daemon=True).start()
print(json.dumps({'http': http.server_port, 'https': https.server_port}), flush=True)
threading.Event().wait()
