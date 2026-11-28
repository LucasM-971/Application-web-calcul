const express = require('express');
const { requireAdminPageAccess } = require('../../middleware/auth');

module.exports = function adminRoutes(controllers) {
  const router = express.Router();
  const { admin } = controllers;

  router.get('/gestion-utilisateur', requireAdminPageAccess, admin.renderAdminUsersPage);
  router.get('/admin/utilisateurs', requireAdminPageAccess, admin.renderAdminUsersPage);
  router.get(['/gestion-ports', '/admin/ports'], requireAdminPageAccess, admin.renderPortsAdminPage);

  router.post(['/gestion-utilisateur', '/admin/utilisateurs', '/api/utilisateurs-internes'], requireAdminPageAccess, admin.createInternalUser);
  router.put(['/admin/utilisateurs/:id', '/api/utilisateurs-internes/:id'], requireAdminPageAccess, admin.updateInternalUser);
  router.post(['/admin/utilisateurs/:id', '/api/utilisateurs-internes/:id'], requireAdminPageAccess, admin.updateInternalUser);
  router.delete(['/admin/utilisateurs/:id', '/api/utilisateurs-internes/:id'], requireAdminPageAccess, admin.deleteInternalUser);

  router.post(['/admin/ports', '/api/ports'], requireAdminPageAccess, admin.createPort);
  router.put(['/admin/ports/:id', '/api/ports/:id'], requireAdminPageAccess, admin.updatePort);
  router.post(['/admin/ports/:id', '/api/ports/:id'], requireAdminPageAccess, admin.updatePort);
  router.delete(['/admin/ports/:id', '/api/ports/:id'], requireAdminPageAccess, admin.deletePortById);
  router.delete('/api/ports', requireAdminPageAccess, admin.deletePortByName);

  return router;
};
