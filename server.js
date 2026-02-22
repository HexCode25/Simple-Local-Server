const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec, spawn } = require('child_process');
const url = require('url');

let config = loadConfig();
let server = null;
let currentPort = config.port || 8080;
let currentDir = process.cwd();
let isRunning = false;
let startTime = null;

const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
    if (args[i] === '-p' || args[i] === '--port') {
        currentPort = parseInt(args[i + 1]) || 8080;
    } else if (args[i] === '-d' || args[i] === '--dir') {
        currentDir = args[i + 1];
    } else if (!args[i].startsWith('-')) {
        currentDir = args[i];
    }
}

function loadConfig() {
    const configPath = path.join(__dirname, 'server.config.json');
    if (fs.existsSync(configPath)) {
        try {
            return JSON.parse(fs.readFileSync(configPath, 'utf8'));
        } catch (e) {
            return {};
        }
    }
    return {};
}

function saveConfig() {
    config.port = currentPort;
    config.rootDir = currentDir;
    fs.writeFileSync(path.join(__dirname, 'server.config.json'), JSON.stringify(config, null, 2));
}

const mimeTypes = {
    '.html': 'text/html',
    '.js': 'application/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.pdf': 'application/pdf',
    '.zip': 'application/zip',
    '.md': 'text/markdown',
    '.txt': 'text/plain'
};

function getMimeType(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    return mimeTypes[ext] || 'application/octet-stream';
}

function serveFile(filePath, res) {
    fs.readFile(filePath, (err, data) => {
        if (err) {
            res.writeHead(404, { 'Cache-Control': 'no-cache' });
            res.end('404 Not Found');
            return;
        }
        res.writeHead(200, { 
            'Content-Type': getMimeType(filePath),
            'Cache-Control': 'no-cache, no-store, must-revalidate'
        });
        res.end(data);
    });
}

function generateDirectoryListing(dirPath, reqPath) {
    const items = fs.readdirSync(dirPath).map(name => {
        const fullPath = path.join(dirPath, name);
        const stats = fs.statSync(fullPath);
        return {
            name,
            isDir: stats.isDirectory(),
            size: stats.isDirectory() ? '-' : formatSize(stats.size)
        };
    }).sort((a, b) => {
        if (a.isDir && !b.isDir) return -1;
        if (!a.isDir && b.isDir) return 1;
        return a.name.localeCompare(b.name);
    });

    return `<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <title>Index of ${reqPath}</title>
    <style>
        body { font-family: 'Segoe UI', sans-serif; background: #0f0f23; color: #fff; padding: 40px; }
        h1 { color: #00d4ff; margin-bottom: 20px; }
        a { color: #00d4ff; text-decoration: none; }
        a:hover { color: #fff; }
        ul { list-style: none; padding: 0; }
        li { padding: 10px; margin: 5px 0; background: rgba(255,255,255,0.05); border-radius: 8px; }
        .size { color: #888; float: right; }
    </style>
</head>
<body>
    <h1>📁 Index of ${reqPath}</h1>
    <ul>
        ${reqPath !== '/' ? '<li><a href="..">⬆️ ..</a></li>' : ''}
        ${items.map(i => `<li><a href="${reqPath}${i.name}${i.isDir ? '/' : ''}">${i.isDir ? '📁' : '📄'} ${i.name}</a><span class="size">${i.size}</span></li>`).join('')}
    </ul>
</body>
</html>`;
}

function formatSize(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function scanForIndexes(dir, relativePath, indexes, depth = 0) {
    if (depth > 3) return;
    
    try {
        const items = fs.readdirSync(dir);
        
        if (items.includes('index.html')) {
            indexes.push(relativePath || '/');
        }
        
        items.forEach(item => {
            const fullPath = path.join(dir, item);
            const stats = fs.statSync(fullPath);
            if (stats.isDirectory() && !item.startsWith('.') && item !== 'node_modules') {
                scanForIndexes(fullPath, relativePath ? relativePath + '/' + item : '/' + item, indexes, depth + 1);
            }
        });
    } catch (e) {}
}

const requestHandler = (req, res) => {
    const parsedUrl = url.parse(req.url);
    
    if (parsedUrl.pathname === '/admin' || parsedUrl.pathname === '/admin.html') {
        const adminPath = path.join(__dirname, 'admin.html');
        fs.readFile(adminPath, (err, data) => {
            if (err) {
                res.writeHead(404);
                res.end('Admin not found');
                return;
            }
            res.writeHead(200, { 'Content-Type': 'text/html' });
            res.end(data);
        });
        return;
    }
    
    if (parsedUrl.pathname === '/gui' || parsedUrl.pathname === '/gui.html') {
        const guiPath = path.join(__dirname, 'web-gui.html');
        fs.readFile(guiPath, (err, data) => {
            if (err) {
                res.writeHead(404);
                res.end('GUI not found');
                return;
            }
            res.writeHead(200, { 'Content-Type': 'text/html' });
            res.end(data);
        });
        return;
    }
    
    if (parsedUrl.pathname === '/api/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ 
            running: isRunning, 
            port: currentPort, 
            dir: currentDir,
            startTime: startTime
        }));
        return;
    }
    
    if (parsedUrl.pathname === '/api/scanIndexes') {
        const indexes = [];
        scanForIndexes(currentDir, '', indexes);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ indexes }));
        return;
    }
    
    if (parsedUrl.pathname === '/api/selectFolder') {
        const { execSync } = require('child_process');
        try {
            console.log('Opening folder dialog...');
            const folderPath = execSync('powershell -Command "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.FolderBrowserDialog; $f.ShowDialog() | Out-Null; $f.SelectedPath"', { encoding: 'utf8', stdio: 'pipe' }).trim();
            console.log('Selected:', folderPath);
            
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ path: folderPath || '' }));
        } catch (err) {
            console.log('Error:', err.message);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ path: '' }));
        }
        return;
    }
    
    if (parsedUrl.pathname === '/api/start' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            try {
                const data = JSON.parse(body);
                if (data.port) currentPort = parseInt(data.port);
                if (data.dir) {
                    const newDir = path.resolve(data.dir);
                    if (fs.existsSync(newDir) && fs.statSync(newDir).isDirectory()) {
                        currentDir = newDir;
                        console.log(`\n📂 Directory changed to: ${currentDir}`);
                    } else {
                        res.writeHead(400);
                        res.end(JSON.stringify({ error: 'Directory does not exist' }));
                        return;
                    }
                }
                saveConfig();
                startServer();
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, port: currentPort, dir: currentDir }));
            } catch (e) {
                res.writeHead(400);
                res.end(JSON.stringify({ error: e.message }));
            }
        });
        return;
    }
    
    if (parsedUrl.pathname === '/api/stop' && req.method === 'POST') {
        stopServer();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true }));
        return;
    }
    
    if (parsedUrl.pathname === '/api/restart' && req.method === 'POST') {
        stopServer();
        setTimeout(() => startServer(), 500);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true }));
        return;
    }
    
    if (parsedUrl.pathname === '/api/config' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            try {
                const data = JSON.parse(body);
                Object.assign(config, data);
                saveConfig();
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true }));
            } catch (e) {
                res.writeHead(400);
                res.end(JSON.stringify({ error: e.message }));
            }
        });
        return;
    }
    
    if (parsedUrl.pathname === '/api/setPort' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            try {
                const data = JSON.parse(body);
                currentPort = parseInt(data.port);
                saveConfig();
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, port: currentPort }));
            } catch (e) {
                res.writeHead(400);
                res.end(JSON.stringify({ error: e.message }));
            }
        });
        return;
    }
    
    if (parsedUrl.pathname === '/api/setDir' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            try {
                const data = JSON.parse(body);
                currentDir = data.dir;
                saveConfig();
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, dir: currentDir }));
            } catch (e) {
                res.writeHead(400);
                res.end(JSON.stringify({ error: e.message }));
            }
        });
        return;
    }
    
    let filePath = path.join(currentDir, parsedUrl.pathname);
    filePath = path.normalize(filePath);
    
    if (!filePath.startsWith(path.normalize(currentDir))) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
    }
    
    fs.stat(filePath, (err, stats) => {
        if (err || !stats) {
            res.writeHead(404);
            res.end('404 Not Found');
            return;
        }
        
        if (stats.isDirectory()) {
            const indexPath = path.join(filePath, 'index.html');
            if (fs.existsSync(indexPath)) {
                serveFile(indexPath, res);
            } else {
                res.writeHead(200, { 'Content-Type': 'text/html' });
                res.end(generateDirectoryListing(filePath, parsedUrl.pathname));
            }
        } else {
            serveFile(filePath, res);
        }
    });
};

function startServer() {
    if (server) {
        server.close();
    }
    
    startTime = Date.now();
    server = http.createServer(requestHandler);
    server.listen(currentPort, () => {
        isRunning = true;
        console.log(`\n✅ Server running at http://localhost:${currentPort}`);
        console.log(`📂 Serving: ${currentDir}`);
        console.log(`🌐 Admin Panel: http://localhost:${currentPort}/admin.html\n`);
    });
    
    server.on('error', (err) => {
        console.error(`Error: ${err.message}`);
        isRunning = false;
    });
}

function stopServer() {
    if (server) {
        server.close();
        server = null;
        isRunning = false;
        startTime = null;
        console.log('\n⏹️ Server stopped');
    }
}

startServer();

process.on('SIGINT', () => {
    stopServer();
    process.exit();
});
