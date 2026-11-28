# Cabinet BBS

Application web Node.js/Express pour la gestion des opérations Cabinet BBS:
bateaux, clients, affréteurs, mesures, recueil de jauge, exports PDF/XLS et
envois d'emails.

## Fonctionnalités

- Authentification avec sessions persistées côté serveur.
- Gestion des bateaux, clients, affréteurs, utilisateurs internes et ports.
- Saisie, modification, validation et consultation des mesures.
- Export PDF des mesures et export XLS du recueil de jauge.
- Envoi d'emails via SMTP, avec fallback possible vers sendmail selon
  l'hébergement.
- Réinitialisation de mot de passe par email.
- Endpoint de santé `/health` pour la supervision.

## Stack technique

- Node.js `>=20`
- Express 5
- EJS pour les vues serveur
- MySQL via `mysql2`
- Nodemailer pour les emails

## Prérequis

Avant de démarrer en local, installer:

- Node.js 20 ou plus récent
- MySQL accessible depuis la machine
- Une base MySQL contenant les tables métier de l'application

Certaines tables techniques peuvent être créées automatiquement au besoin
(`password_reset_tokens`, tables de fiches/correspondances bateau), mais le
schéma métier principal doit déjà exister ou être importé.

## Installation locale

1. Installer les dépendances:

```sh
npm install
```

2. Créer le fichier de configuration local:

```sh
cp .env.example .env.local
```

3. Modifier `.env.local` avec les accès MySQL et SMTP du poste.

4. Démarrer l'application:

```sh
npm start
```

Avec le fichier d'exemple, l'application est disponible sur:

```text
http://localhost:6072
```

Si vous changez `PORT`, mettez aussi à jour `APP_BASE_URL` avec la même URL
publique. Les liens envoyés par email utilisent cette valeur.

## Configuration

Les fichiers `.env`, `.env.local` et `.env.*.local` ne sont pas versionnés. Ils
contiennent les secrets et la configuration propre à chaque environnement.

Pour le développement local, utilisez plutôt `.env.local`. Après un nouveau
clone Git, il faut recréer ce fichier à partir de `.env.example`.

### Serveur

```env
PORT=6072
APP_BASE_URL=http://localhost:6072
```

- `PORT`: port HTTP utilisé par Express.
- `APP_BASE_URL`: URL absolue utilisée pour générer les liens publics,
  notamment les liens de réinitialisation de mot de passe.

### Base MySQL locale

```env
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=
DB_NAME=cabinetbbs
```

Ces variables sont utilisées si aucune URL MySQL
complète n'est fournie.

### Base MySQL hébergée

En production, renseigner les variables dans le panneau de l'hébergeur. L'application accepte soit une URL complète, soit les champs séparés:

```env
MYSQL_URL=mysql://user:password@host:3306/database
MYSQLHOST=
MYSQLPORT=
MYSQLUSER=
MYSQLPASSWORD=
MYSQLDATABASE=
```

Si l'hébergeur impose TLS pour MySQL:

```env
DB_SSL=true
DB_SSL_REJECT_UNAUTHORIZED=true
```

Laissez `DB_SSL` vide en local sauf si votre serveur MySQL demande explicitement
une connexion chiffrée.

### Import SQL du recueil de jauge

Le fichier `data/bateaux-jauge-import.sql` est prêt à importer dans MySQL, par
exemple depuis phpMyAdmin sur Hostinger. Il est généré depuis
`data/bateaux-jauge-normalise.xlsx`.

L'import met à jour ou crée les fiches dans `bateaux`, puis remplace les 8
correspondances de jauge dans `bateau_correspondances` pour chaque bateau du
fichier.

### Sessions

```env
SESSION_MAX_AGE_DAYS=30
SESSION_COOKIE_SECURE=
SESSION_STORE_PATH=
PASSWORD_RESET_TOKEN_TTL_MINUTES=60
```

- `SESSION_COOKIE_SECURE` vide active le mode automatique: cookie non sécurisé
  en HTTP local, cookie sécurisé en production (`NODE_ENV=production`).
- `SESSION_STORE_PATH` vide utilise `data/sessions.json` en local et `/tmp` en
  production.
- `PASSWORD_RESET_TOKEN_TTL_MINUTES` règle la durée de validité des liens de
  réinitialisation.

### Emails

```env
EMAIL_TRANSPORT=auto
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=no-reply@example.com
SMTP_PASS=
SMTP_FROM=no-reply@example.com
SMTP_FROM_NAME="Cabinet BBS"
SMTP_TIMEOUT_MS=15000
```

Modes possibles pour `EMAIL_TRANSPORT`:

- `auto`: SMTP d'abord, puis fallback sendmail si SMTP échoue et que sendmail
  est disponible.
- `smtp`: SMTP uniquement, sans fallback.
- `smtp-only`: SMTP uniquement, sans fallback.
- `sendmail`: envoi direct via le binaire sendmail de l'hébergeur.

Pour Hostinger, la configuration courante ressemble généralement à:

```env
EMAIL_TRANSPORT=smtp-only
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_SECURE=true
```

Gardez le mot de passe SMTP uniquement dans `.env.local` ou dans les variables
secrètes de l'hébergeur.

## Scripts utiles

Démarrer le serveur:

```sh
npm start
```

Tester la connexion SMTP sans envoyer d'email:

```sh
npm run smtp:check
```

Tester le transport email utilisé par l'application:

```sh
npm run email:check
```

Ces commandes aident à distinguer un problème de configuration, de DNS, de port
SMTP bloqué, de TLS/certificat ou d'authentification.

## Structure du projet

```text
server.js                  Point d'entrée Express et routes principales
src/db.js                  Pool MySQL partagé
src/email-service.js       Configuration et envoi des emails
src/pdf-service.js         Génération des PDF
src/auth-service.js        Authentification et reset de mot de passe
middleware/auth.js         Sessions et protections de routes
public/views/              Pages EJS et layout
public/css/                Styles par page
public/assets/             Images et CSS global
scripts/                   Diagnostics SMTP/email
```

## Dépannage rapide

- Page de connexion inaccessible: vérifier `npm start`, `PORT` et l'URL
  ouverte dans le navigateur.
- Erreur base de données: vérifier `DB_HOST`, `DB_PORT`, `DB_USER`,
  `DB_PASSWORD`, `DB_NAME` ou `MYSQL_URL`.
- Email non envoyé: lancer `npm run smtp:check`, puis `npm run email:check`.
- Lien de reset incorrect: vérifier `APP_BASE_URL`.
- Connexion qui saute en production HTTPS: vérifier `SESSION_COOKIE_SECURE` et
  `NODE_ENV=production`.
