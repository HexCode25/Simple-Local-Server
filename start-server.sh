#!/bin/bash
echo "============================================"
echo "  Local Server - Enhanced Version"
echo "============================================"
echo ""

# Check if Node.js is available
if command -v node &> /dev/null; then
    echo "[OK] Node.js found"
    echo ""
    
    # Check if dependencies are installed
    if [ ! -d "node_modules" ]; then
        echo "[INFO] Installing dependencies..."
        npm install
        echo ""
    fi
    
    echo "Starting server..."
    echo ""
    node server.js "$@"
    
# Check if Python is available (fallback)
elif command -v python3 &> /dev/null; then
    echo "[OK] Python found - starting simple server..."
    python3 -m http.server 8000
elif command -v python &> /dev/null; then
    echo "[OK] Python found - starting simple server..."
    python -m http.server 8000
else
    echo "[ERROR] No server found!"
    echo "Please install Node.js (recommended) or Python"
    echo "Node.js: https://nodejs.org/"
    echo "Python: https://www.python.org/downloads/"
    exit 1
fi
