module.exports = function createBoatController(context) {
  const {
    boatRepository,
    renderWithLayout,
    renderErrorPage,
    handleMutationError,
    sendMutationSuccess,
    todayIsoDate,
    saveBoat,
    loadBoatsForPage,
    loadBoatFicheSlip,
    createMeasureSlipPdf,
  } = context;

    async function renderBoatsPage(req, res) {
      try {
        const rows = await loadBoatsForPage();
        renderWithLayout(res, 'pages/bateau', {
          title: 'Gestion des bateaux',
          bateaux: rows,
          editId: req.query?.edit || '',
          openCreateBoatModal: req.query?.new === '1',
          today: todayIsoDate(),
          stylesheets: ['/css/bateau.css'],
        });
      } catch (err) {
        console.error('Erreur récupération bateaux:', err.message);
        renderWithLayout(res, 'pages/bateau', {
          title: 'Gestion des bateaux',
          bateaux: [],
          editId: '',
          openCreateBoatModal: false,
          today: todayIsoDate(),
          stylesheets: ['/css/bateau.css'],
        });
      }
    }

    function redirectNewBoat(req, res) {
      return res.redirect('/bateau?new=1');
    }

    function redirectEditBoat(req, res) {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) return res.redirect('/bateau');

      return res.redirect('/bateau?edit=' + encodeURIComponent(id));
    }

    async function createBoat(req, res) {
      try {
        await saveBoat(req.body || {});
        return sendMutationSuccess(req, res, '/bateau');
      } catch (error) {
        return handleMutationError(req, res, "Impossible d'enregistrer le bateau", error);
      }
    }

    async function updateBoat(req, res) {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant bateau invalide' });
      }

      try {
        await saveBoat(req.body || {}, id);
        return sendMutationSuccess(req, res, '/bateau');
      } catch (error) {
        return handleMutationError(req, res, 'Impossible de modifier le bateau', error);
      }
    }

    async function deleteBoat(req, res) {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant bateau invalide' });
      }

      try {
        await boatRepository.deleteBoat(id);
        return res.sendStatus(200);
      } catch (error) {
        return handleMutationError(req, res, 'Impossible de supprimer le bateau', error);
      }
    }

    async function handleBoatFichePdf(req, res) {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant fiche bateau invalide' });
      }

      try {
        const fiche = await loadBoatFicheSlip(id);
        if (!fiche) {
          return renderErrorPage(req, res, 404, { message: 'Fiche bateau introuvable.' });
        }

        const pdf = createMeasureSlipPdf(fiche, { user: req.user });
        const filename = `fiche-bateau-${String(id).padStart(5, '0')}.pdf`;

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send(pdf);
      } catch (error) {
        return handleMutationError(req, res, 'Impossible de generer le PDF de la fiche bateau', error);
      }
    }

  return {
    renderBoatsPage,
    redirectNewBoat,
    redirectEditBoat,
    createBoat,
    updateBoat,
    deleteBoat,
    handleBoatFichePdf,
  };
};
