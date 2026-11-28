module.exports = function createAdminController(context) {
  const {
    userRepository,
    portRepository,
    hashPassword,
    renderWithLayout,
    renderErrorPage,
    handleMutationError,
    sendMutationSuccess,
    canManageInternalAdminUsers,
    isInternalAdminRole,
    loadInternalUserMutationTarget,
    denyAdminUserMutation,
    loadInternalUsers,
    loadPortsForAdmin,
    buildPortFromBody,
    validatePort,
    buildInternalUserFromBody,
    internalUserDatabaseRole,
    validateInternalUser,
  } = context;

    async function renderAdminUsersPage(req, res, options = {}) {
      const showPortsOnly = Boolean(options.showPortsOnly);
      const [utilisateurs, ports] = await Promise.all([
        showPortsOnly ? Promise.resolve([]) : loadInternalUsers(),
        showPortsOnly ? loadPortsForAdmin() : Promise.resolve([]),
      ]);

      renderWithLayout(res, 'pages/gestion-utilisateur', {
        title: showPortsOnly ? 'Gestion des ports' : 'Gestion des utilisateurs',
        utilisateurs,
        ports,
        showPortsOnly,
        canManageInternalAdminUsers: canManageInternalAdminUsers(req.user),
        stylesheets: ['/css/gestion-utilisateur.css'],
      });
    }

    async function renderPortsAdminPage(req, res) {
      return renderAdminUsersPage(req, res, { showPortsOnly: true });
    }

    async function createInternalUser(req, res) {
      const user = buildInternalUserFromBody(req.body || {});
      const validationError = validateInternalUser(user, { isCreate: true });

      if (validationError) {
        return renderErrorPage(req, res, 400, { message: validationError });
      }

      if (!canManageInternalAdminUsers(req.user) && user.role === 'admin') {
        return denyAdminUserMutation(req, res, 'Seul un administrateur peut créer un compte admin.');
      }

      try {
        await userRepository.insertInternalUser({
          lastName: user.lastName,
          firstName: user.firstName,
          email: user.email,
          login: user.login,
          passwordHash: hashPassword(user.password),
          role: internalUserDatabaseRole(user),
        });
        return sendMutationSuccess(req, res, '/gestion-utilisateur');
      } catch (error) {
        return handleMutationError(req, res, "Impossible d'enregistrer l'utilisateur", error);
      }
    }


    async function updateInternalUser(req, res) {
      const id = Number.parseInt(req.params.id, 10);

      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant utilisateur invalide' });
      }

      const user = buildInternalUserFromBody(req.body || {});
      const validationError = validateInternalUser(user);

      if (validationError) {
        return renderErrorPage(req, res, 400, { message: validationError });
      }

      if (!canManageInternalAdminUsers(req.user) && user.role === 'admin') {
        return denyAdminUserMutation(req, res, 'Seul un administrateur peut attribuer le rôle admin.');
      }

      const passwordChanged = Boolean(user.password) && user.password !== user.storedPassword;
      const userFields = {
        lastName: user.lastName,
        firstName: user.firstName,
        email: user.email,
        login: user.login,
        role: internalUserDatabaseRole(user),
        passwordHash: passwordChanged ? hashPassword(user.password) : null,
      };

      try {
        if (!canManageInternalAdminUsers(req.user)) {
          const target = await loadInternalUserMutationTarget(id);

          if (!target) {
            return renderErrorPage(req, res, 404, { message: 'Utilisateur introuvable' });
          }

          if (isInternalAdminRole(target.role)) {
            return denyAdminUserMutation(req, res);
          }
        }

        await userRepository.updateInternalUser(id, userFields);
        return sendMutationSuccess(req, res, '/gestion-utilisateur');
      } catch (error) {
        return handleMutationError(req, res, "Impossible de modifier l'utilisateur", error);
      }
    }

    async function deleteInternalUser(req, res) {
      const id = Number.parseInt(req.params.id, 10);

      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant utilisateur invalide' });
      }

      try {
        if (!canManageInternalAdminUsers(req.user)) {
          const target = await loadInternalUserMutationTarget(id);

          if (!target) {
            return renderErrorPage(req, res, 404, { message: 'Utilisateur introuvable' });
          }

          if (isInternalAdminRole(target.role)) {
            return denyAdminUserMutation(req, res, 'Seul un administrateur peut supprimer un compte admin.');
          }
        }

        await userRepository.deleteInternalUser(id);
        return sendMutationSuccess(req, res, '/gestion-utilisateur');
      } catch (error) {
        return handleMutationError(req, res, "Impossible de supprimer l'utilisateur", error);
      }
    }

    async function createPort(req, res) {
      const port = buildPortFromBody(req.body || {});
      const validationError = validatePort(port);

      if (validationError) {
        return renderErrorPage(req, res, 400, { message: validationError });
      }

      try {
        await portRepository.insertPort(port.name);
        return sendMutationSuccess(req, res, '/gestion-utilisateur');
      } catch (error) {
        return handleMutationError(req, res, "Impossible d'enregistrer le port", error);
      }
    }


    async function updatePort(req, res) {
      const id = Number.parseInt(req.params.id, 10);

      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant port invalide' });
      }

      const port = buildPortFromBody(req.body || {});
      const validationError = validatePort(port);

      if (validationError) {
        return renderErrorPage(req, res, 400, { message: validationError });
      }

      try {
        const found = await portRepository.renamePort(id, port.name);

        if (!found) {
          return renderErrorPage(req, res, 404, { message: 'Port introuvable' });
        }

        return sendMutationSuccess(req, res, '/gestion-utilisateur');
      } catch (error) {
        return handleMutationError(req, res, 'Impossible de modifier le port', error);
      }
    }

    async function deletePortById(req, res) {
      const id = Number.parseInt(req.params.id, 10);

      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant port invalide' });
      }

      try {
        const deletedCount = await portRepository.deletePortById(id);

        if (!deletedCount) {
          return renderErrorPage(req, res, 404, { message: 'Port introuvable' });
        }

        return sendMutationSuccess(req, res, '/gestion-utilisateur');
      } catch (error) {
        return handleMutationError(req, res, 'Impossible de supprimer le port', error);
      }
    }

    async function deletePortByName(req, res) {
      const portName = String(req.body?.name || req.query?.name || '').trim();

      if (!portName) {
        return renderErrorPage(req, res, 400, { message: 'Nom de port obligatoire.' });
      }

      try {
        const deletedCount = await portRepository.deletePortByName(portName);
        if (deletedCount === 0) {
          return renderErrorPage(req, res, 404, { message: 'Port introuvable.' });
        }

        return res.json({ success: true });
      } catch (error) {
        return handleMutationError(req, res, 'Impossible de supprimer le port', error);
      }
    }


  return {
    renderAdminUsersPage,
    renderPortsAdminPage,
    createInternalUser,
    updateInternalUser,
    deleteInternalUser,
    createPort,
    updatePort,
    deletePortById,
    deletePortByName,
  };
};
