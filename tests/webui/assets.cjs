const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const types = {
    '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json',
    '.woff': 'font/woff', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon'
};

function serveAsset(root, pathname, res, gzip = false) {
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
    const compressed = gzip && fs.existsSync(file + '.gz');
    fs.readFile(compressed ? file + '.gz' : file, (error, data) => {
        if (error) return res.writeHead(404).end();
        if (compressed) {
            res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Vary', 'Accept-Encoding');
        }
        res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
        res.end(data);
    });
}

function assetServer(root) {
    return http.createServer((req, res) => {
        const url = new URL(req.url, 'http://localhost');
        serveAsset(root, decodeURIComponent(url.pathname), res);
    });
}

module.exports = {assetServer, serveAsset};
