module.exports = function createAffreteurController(context) {
  const {
    affreteurRepository,
    AFFRETEUR_EMAIL_COLUMNS,
    renderWithLayout,
    renderErrorPage,
    handleMutationError,
    sendMutationSuccess,
    firstValue,
    emailListFromRow,
    emailListFromBody,
    emailColumnValues,
  } = context;

    function buildAffreteurFromBody(body = {}) {
      const password = firstValue(body.password);
      const storedPassword = firstValue(body.storedPassword);
      const emails = emailListFromBody(body, AFFRETEUR_EMAIL_COLUMNS);

      return {
        name: String(body.name || '').trim() || 'Nouvel affréteur',
        email: emails[0] || '',
        emails,
        login: String(body.login || '').trim(),
        password: String(password || ''),
        storedPassword: String(storedPassword || ''),
      };
    }


    async function updateAffreteurInDatabase(id, affreteur) {
      const emailFields = await emailColumnValues('affreteurs', AFFRETEUR_EMAIL_COLUMNS, affreteur.emails);
      const columns = ['nom', ...emailFields.columns, 'login'];
      const values = [affreteur.name, ...emailFields.values, affreteur.login];

      if (affreteur.password !== affreteur.storedPassword) {
        columns.push('password');
        values.push(affreteur.password);
      }

      await affreteurRepository.updateAffreteur(id, columns, values);
    }

    async function renderAffreteursPage(req, res) {
      try {
        const rows = await affreteurRepository.findAllAffreteurs();
        rows.forEach((affreteur) => {
          affreteur.emails = emailListFromRow(affreteur, AFFRETEUR_EMAIL_COLUMNS);
        });
        renderWithLayout(res, 'pages/affreteurs', {
          title: 'Gestion des affréteurs',
          affreteurs: rows,
          stylesheets: ['/css/affreteurs.css'],
        });
      } catch (err) {
        console.error('Erreur récupération affréteurs:', err.message);
        renderWithLayout(res, 'pages/affreteurs', {
          title: 'Gestion des affréteurs',
          affreteurs: [],
          stylesheets: ['/css/affreteurs.css'],
        });
      }
    }

    async function createAffreteur(req, res) {
      const affreteur = buildAffreteurFromBody(req.body || {});

      try {
        const emailFields = await emailColumnValues('affreteurs', AFFRETEUR_EMAIL_COLUMNS, affreteur.emails);
        const columns = ['nom', ...emailFields.columns, 'login'];
        const values = [affreteur.name, ...emailFields.values, affreteur.login];

        columns.push('password');
        values.push(affreteur.password);

        await affreteurRepository.insertAffreteur(columns, values);
        return sendMutationSuccess(req, res, '/affreteurs');
      } catch (error) {
        return handleMutationError(req, res, "Impossible d'enregistrer l'affréteur", error);
      }
    }

    async function updateAffreteurJson(req, res) {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant affréteur invalide' });
      }

      try {
        const affreteur = buildAffreteurFromBody(req.body || {});
        await updateAffreteurInDatabase(id, affreteur);
        return res.json({ success: true });
      } catch (err) {
        return handleMutationError(req, res, "Impossible de modifier l'affréteur", err);
      }
    }

    async function updateAffreteur(req, res) {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant affréteur invalide' });
      }

      try {
        const affreteur = buildAffreteurFromBody(req.body || {});
        await updateAffreteurInDatabase(id, affreteur);
        return sendMutationSuccess(req, res, '/affreteurs');
      } catch (err) {
        return handleMutationError(req, res, "Impossible de modifier l'affréteur", err);
      }
    }

    async function deleteAffreteur(req, res) {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant affréteur invalide' });
      }

      try {
        await affreteurRepository.deleteAffreteur(id);
        return res.sendStatus(200);
      } catch (error) {
        return handleMutationError(req, res, "Impossible de supprimer l'affréteur", error);
      }
    }

  return {
    renderAffreteursPage,
    createAffreteur,
    updateAffreteurJson,
    updateAffreteur,
    deleteAffreteur,
  };
};
