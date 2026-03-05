#!/usr/bin/env python3
"""Dev server with no-cache headers and CORS support.

Usage:
  python3 serve.py            # HTTP on port 8080
  python3 serve.py --https    # HTTPS on port 8080 (requires mkcert)
  python3 serve.py --https 9090  # HTTPS on custom port
  python3 serve.py 9090       # HTTP on custom port
"""

import http.server
import ssl
import sys
import os
import socket
import subprocess
import shutil

class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        self.send_header('Access-Control-Allow-Origin', '*')
        super().end_headers()

    def log_message(self, format, *args):
        # Quieter logging — skip 200s for static files
        if len(args) >= 2 and '200' in str(args[1]):
            return
        super().log_message(format, *args)


def get_lan_ip():
    """Get the machine's LAN IP address."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(0.1)
        s.connect(('8.8.8.8', 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return None


def ensure_certs(cert_dir, lan_ip):
    """Generate TLS certs using mkcert. Returns (cert_path, key_path)."""
    os.makedirs(cert_dir, exist_ok=True)
    cert_path = os.path.join(cert_dir, 'cert.pem')
    key_path = os.path.join(cert_dir, 'key.pem')

    # Check if mkcert is installed
    if not shutil.which('mkcert'):
        print('\n❌ mkcert is not installed.')
        print('   Install it with: brew install mkcert && mkcert -install')
        print('   Then re-run: python3 serve.py --https\n')
        sys.exit(1)

    # Ensure the local CA is installed
    try:
        subprocess.run(['mkcert', '-install'], check=True,
                       capture_output=True, text=True)
    except subprocess.CalledProcessError as e:
        print(f'⚠️  mkcert -install warning: {e.stderr.strip()}')

    # Generate certs for localhost + LAN IP
    hosts = ['localhost', '127.0.0.1', '::1']
    if lan_ip:
        hosts.append(lan_ip)

    # Check if existing cert covers the right hosts
    needs_regen = not os.path.exists(cert_path) or not os.path.exists(key_path)
    if not needs_regen and lan_ip:
        # Regenerate if LAN IP changed (simple check: look for IP in cert)
        try:
            result = subprocess.run(
                ['openssl', 'x509', '-in', cert_path, '-noout', '-text'],
                capture_output=True, text=True
            )
            if lan_ip not in result.stdout:
                needs_regen = True
        except Exception:
            needs_regen = True

    if needs_regen:
        print(f'🔐 Generating TLS certificates for: {", ".join(hosts)}')
        subprocess.run(
            ['mkcert', '-cert-file', cert_path, '-key-file', key_path] + hosts,
            check=True
        )

    return cert_path, key_path


def print_banner(protocol, port, lan_ip):
    """Print startup banner with URLs."""
    print(f'\n{"="*60}')
    print(f'  Rosalind Dev Server ({protocol.upper()})')
    print(f'{"="*60}')
    print(f'  Local:   {protocol}://localhost:{port}')
    if lan_ip:
        print(f'  Network: {protocol}://{lan_ip}:{port}')
    if protocol == 'https' and lan_ip:
        print(f'\n  📱 iPhone: visit {protocol}://{lan_ip}:{port}')
        print(f'     → "Add to Home Screen" for standalone PWA')
        print(f'     (Trust the CA first — see MOBILE-SETUP.md)')
    print(f'{"="*60}\n')


def main():
    args = [a for a in sys.argv[1:] if a != '--https']
    use_https = '--https' in sys.argv

    port = int(args[0]) if args else 8080
    lan_ip = get_lan_ip()

    server = http.server.HTTPServer(('0.0.0.0', port), NoCacheHandler)

    if use_https:
        cert_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.cert')
        cert_path, key_path = ensure_certs(cert_dir, lan_ip)

        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(cert_path, key_path)
        server.socket = ctx.wrap_socket(server.socket, server_side=True)
        print_banner('https', port, lan_ip)
    else:
        print_banner('http', port, lan_ip)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nShutting down.')
        server.server_close()


if __name__ == '__main__':
    main()
