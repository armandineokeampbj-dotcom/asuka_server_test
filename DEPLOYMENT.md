# Guide de Déploiement - Asuka Backend

## ✅ Checklist de Production

- ✓ JWT_SECRET configuré (32+ caractères)
- ✓ NODE_ENV=production
- ✓ MONGODB_URI pointant vers MongoDB Atlas (production)
- ✓ FRONTEND_URL correct
- ✓ CORS configuré correctement
- ✓ Admin middleware sécurisé (vérification des rôles)
- ✓ Validation input complète
- ✓ Rate limiting activé
- ✓ Error handling robuste
- ✓ Build test réussi

## Environnements supportés

- **Railway** (recommandé - plus facile)
- **Vercel** (serverless)
- **Docker** (AWS, Heroku, etc.)
- **Auto-hébergé** (VPS, serveur)

## Variables d'environnement requises

```bash
NODE_ENV=production
PORT=3001
JWT_SECRET=your-very-secure-random-key-here
MONGODB_URI=mongodb+srv://user:pass@cluster.mongodb.net/asuka_db
FRONTEND_URL=https://yourdomain.com
```

### 🔑 Génération JWT_SECRET

```bash
# Linux/Mac
openssl rand -base64 32

# PowerShell Windows
[Convert]::ToBase64String((1..32|ForEach-Object{[byte](Get-Random -Minimum 0 -Maximum 256)}))

# Ou utiliser un gestionnaire de secrets
```

## Déploiement sur Railway

1. **Connecter le repo GitHub**
   - Aller sur https://railway.app
   - Créer un nouveau projet
   - Connecter le repo

2. **Ajouter MongoDB Atlas service**
   - Dans Railway: Add MongoDB
   - Ou configurer MONGODB_URI manuellement

3. **Configurer variables d'environnement**
   - Dans Railway dashboard → Variables
   - Ajouter toutes les variables du .env.example

4. **Auto-déploiement**
   - À chaque push sur main/master
   - Railway redéploie automatiquement

## Déploiement avec Docker

### Build local
```bash
docker build -t server-asuka .
docker run -p 3001:3001 \
  -e NODE_ENV=production \
  -e JWT_SECRET=your-secret \
  -e MONGODB_URI=your-db \
  -e FRONTEND_URL=your-frontend \
  server-asuka
```

### Déployer sur AWS, Heroku, etc.
```bash
# Créer image ECR (AWS)
docker build -t server-asuka .
docker tag server-asuka:latest your-registry/server-asuka:latest
docker push your-registry/server-asuka:latest
```

## MongoDB Atlas Setup

1. **Créer un compte gratuit**
   - https://mongodb.com/cloud/atlas
   - Créer cluster M0 (gratuit)

2. **Créer utilisateur de base de données**
   - Security → Database Access
   - Add Database User
   - Générer password fort

3. **Whitelist IP**
   - Security → Network Access
   - Add IP: 0.0.0.0/0 (accès depuis partout)
   - ⚠️ En production: limiter aux IPs connues

4. **Obtenir URI de connexion**
   ```
   mongodb+srv://<username>:<password>@<cluster>.mongodb.net/asuka_db
   ```

## Vérifications après déploiement

```bash
# Health check
curl https://yourdomain.com/api/health

# Réponse attendue:
# {"status":"ok","timestamp":"2024-01-15T10:30:00.000Z","environment":"production"}

# Test authentification
curl -X POST https://yourdomain.com/api/auth/start \
  -H "Content-Type: application/json" \
  -d '{"phone":"+1234567890","country":"US"}'
```

## Monitoring & Logs

### Railway
- Dashboard → Logs (logs en temps réel)
- Environment variables
- Metrics (CPU, Memory)

### Docker
```bash
docker logs <container-id>
docker stats <container-id>
```

## Troubleshooting

### ❌ JWT_SECRET not configured
**Cause**: JWT_SECRET pas défini
**Solution**: Ajouter JWT_SECRET aux variables d'environnement

### ❌ CORS error
**Cause**: FRONTEND_URL incorrecte
**Solution**: Vérifier FRONTEND_URL sans trailing slash

### ❌ MongoDB connection failed
**Cause**: IP not whitelisted ou credentials incorrect
**Solution**: 
- Vérifier IP whitelist MongoDB Atlas
- Tester URI avec MongoDB Compass
- Vérifier credentials URL-encoded

### ❌ Build fails
**Solution**:
```bash
npm install
npm run type-check
npm run build
```

## Performance Tips

- ✓ Rate limiting actif (100 req/15min par défaut)
- ✓ Auth routes: 5 req/15min maximum
- ✓ Pagination sur les transactions (limit: 100)
- ✓ Indices MongoDB sur les champs frequently queried

## Security Checklist

- ✓ Helmet pour headers de sécurité
- ✓ CORS restrictif en production
- ✓ Validation input avec express-validator
- ✓ Bcrypt pour password hashing
- ✓ JWT avec secret fort
- ✓ Rate limiting
- ✓ Role-based access control (admin)
- ✓ Pas de secrets en dur (utiliser .env)

## Mise à jour & Maintenance

```bash
# Mettre à jour dépendances
npm update
npm audit fix

# Tester build
npm run type-check
npm run build

# Push et déploier
git push origin main
# Railway/Docker redéploiera automatiquement
```

## Support & Aide

- 📚 Documentation MongoDB: https://docs.mongodb.com
- 🚂 Railway Docs: https://docs.railway.app
- 🐳 Docker Docs: https://docs.docker.com
- 🔒 Helmet: https://helmetjs.github.io

