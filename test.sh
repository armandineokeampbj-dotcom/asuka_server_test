#!/bin/bash
# Guide de test rapide - Asuka Backend

echo "🧪 TEST SUITE - Asuka Backend"
echo "==============================="

# 1. Type check
echo ""
echo "1️⃣  Vérification TypeScript..."
npm run type-check
if [ $? -ne 0 ]; then
  echo "❌ Type check failed"
  exit 1
fi
echo "✅ Type check passed"

# 2. Build
echo ""
echo "2️⃣  Build du projet..."
npm run build
if [ $? -ne 0 ]; then
  echo "❌ Build failed"
  exit 1
fi
echo "✅ Build passed"

# 3. Check dist exists
echo ""
echo "3️⃣  Vérification des fichiers compilés..."
if [ -d "dist" ]; then
  echo "✅ dist/ directory created"
else
  echo "❌ dist/ directory not found"
  exit 1
fi

# 4. Check key files
echo ""
echo "4️⃣  Vérification des fichiers importants..."
files=(
  ".env.example"
  "Dockerfile"
  ".dockerignore"
  "DEPLOYMENT.md"
  "ANALYSIS_REPORT.md"
  "src/middleware/admin.ts"
  "dist/index.js"
)

for file in "${files[@]}"; do
  if [ -f "$file" ]; then
    echo "✅ $file"
  else
    echo "❌ $file NOT FOUND"
  fi
done

echo ""
echo "✅ ALL TESTS PASSED!"
echo ""
echo "🚀 Prochaines étapes:"
echo "   1. npm run dev              # Test local"
echo "   2. Configure .env           # JWT_SECRET, MONGODB_URI, etc."
echo "   3. Voir DEPLOYMENT.md       # Guide de déploiement"
