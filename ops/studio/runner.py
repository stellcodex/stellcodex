"""Run on a dedicated private host with rootless Docker and cgroup v2."""
import hmac
import json
import os
import secrets
import subprocess
from http.server import BaseHTTPRequestHandler, HTTPServer

IMAGE = "python:3.12-alpine@sha256:3ed2b2d6f92e4b4fce1ae0ea0e6759f05799626387ec288962e947565ab7d3dc"
BOOT = """
import sys,json,pathlib,subprocess
data=json.load(sys.stdin)
for name,text in data['files'].items():
    path=pathlib.Path(name)
    if path.is_absolute() or '..' in path.parts: sys.exit(2)
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(text)
p=subprocess.Popen(['/bin/sh','-c',data['command']],stdin=subprocess.DEVNULL,
                   stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
out=p.stdout.read(65537)
sys.stdout.buffer.write(out[:65536])
if len(out)>65536:
    print('… çıktı sınırı')
    sys.exit(125)
sys.exit(p.wait())
"""


def execute(body):
    name = 'studio-' + secrets.token_hex(12)
    try:
        result = subprocess.run([
            'docker', 'run', '--rm', '-i', '--name', name, '--network=none',
            '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges',
            '--memory=256m', '--cpus=1', '--pids-limit=64', '--user=65534:65534',
            '--tmpfs=/work:rw,size=32m,mode=1777', '--workdir=/work',
            '--log-driver=none', IMAGE, 'python', '-I', '-c', BOOT
        ], input=body, capture_output=True, timeout=15)
        if result.stderr and not result.stdout and result.returncode:
            raise RuntimeError(result.stderr[:500])
        return dict(output=result.stdout.decode(errors='replace'), code=result.returncode)
    except subprocess.TimeoutExpired:
        subprocess.run(['docker', 'rm', '-f', name], capture_output=True, timeout=5)
        return dict(output='Süre doldu', code=124)


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != '/run' or not hmac.compare_digest(
            self.headers.get('Authorization', ''), 'Bearer ' + os.environ['STUDIO_TOKEN']
        ):
            return self.send_error(403)
        if not 0 < int(self.headers.get('Content-Length', '0')) <= 4000000:
            return self.send_error(413)
        self.connection.settimeout(10)
        response = json.dumps(execute(self.rfile.read(int(self.headers['Content-Length']))))
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(response.encode())


if __name__ == '__main__':
    if len(os.environ.get('STUDIO_TOKEN', '')) < 32:
        raise SystemExit('STUDIO_TOKEN required')
    HTTPServer((os.getenv('STUDIO_BIND', '127.0.0.1'), 8965), Handler).serve_forever()
