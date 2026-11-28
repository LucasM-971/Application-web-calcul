
const express = require('express');
const cors = require('cors');
const path = require('path');
const db = require('./db');
const { attachUser, requireAuth, requireMeasureListOnly, requireSameOrigin } = require('./middleware/auth');
const { createControllers } = require('./src/controllers');
const publicRoutes = require('./src/routes/public');
const measureExportRoutes = require('./src/routes/measure-exports');
const pageRoutes = require('./src/routes/pages');
const adminRoutes = require('./src/routes/admin');
const boatRoutes = require('./src/routes/boats');
const measureRoutes = require('./src/routes/measures');
const clientRoutes = require('./src/routes/clients');
const affreteurRoutes = require('./src/routes/affreteurs');
const jaugeRoutes = require('./src/routes/jauge');

const app = express();
const PORT = process.env.PORT || 6077;
const REQUEST_BODY_LIMIT = process.env.REQUEST_BODY_LIMIT || '25mb';
const REQUEST_PARAMETER_LIMIT = Number.parseInt(process.env.REQUEST_PARAMETER_LIMIT || '10000', 10);
app.set('trust proxy', 1);

app.use(cors());
app.use(express.json({ limit: REQUEST_BODY_LIMIT }));
app.use(express.urlencoded({
  extended: true,
  limit: REQUEST_BODY_LIMIT,
  parameterLimit: Number.isFinite(REQUEST_PARAMETER_LIMIT) && REQUEST_PARAMETER_LIMIT > 0
    ? REQUEST_PARAMETER_LIMIT
    : 10000,
}));

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'public/views'));

app.use(express.static(path.join(__dirname, 'public')));
app.use(attachUser);
app.use(requireSameOrigin);

const controllers = createControllers(app, { rootDir: __dirname });

app.use(publicRoutes(controllers));

app.use(requireAuth);

app.use(measureExportRoutes(controllers));

app.use(requireMeasureListOnly);

app.use(pageRoutes(controllers));
app.use(adminRoutes(controllers));
app.use(boatRoutes(controllers));
app.use(measureRoutes(controllers));
app.use(clientRoutes(controllers));
app.use(affreteurRoutes(controllers));
app.use(jaugeRoutes(controllers));

app.use(controllers.error.notFound);

app.use(controllers.error.handleExpressError);

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log('✅ Serveur lancé sur le port ' + PORT);
});

server.on('error', (error) => {
  console.error('Impossible de lancer le serveur sur le port ' + PORT + ':', error.message);
  process.exit(1);
});

function shutdown(signal) {
  console.log(signal + ' reçu, arrêt du serveur...');

  server.close(async () => {
    try {
      await db.end();
    } catch (error) {
      console.error('Impossible de fermer le pool MySQL:', error.message);
    }

    process.exit(0);
  });

  setTimeout(() => {
    console.error('Arrêt forcé après expiration du délai.');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
