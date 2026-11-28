module.exports = function createMeasureController(context) {
  const {
    app,
    measureRepository,
    sendMail,
    splitEmailList,
    addRequiredRecipient,
    createMeasuresPdf,
    createMeasureSlipPdf,
    renderWithLayout,
    wantsJson,
    renderErrorPage,
    handleMutationError,
    checkboxValue,
    todayIsoDate,
    isInternalAccount,
    isInternalStandardUser,
    isAdminRole,
    currentUserAuthorName,
    parseMeasureIds,
    loadMeasureFormOptions,
    deleteMeasureWithChildren,
    saveMeasure,
    loadMeasureForForm,
    canAccessMeasure,
    loadMeasureListRows,
    loadMeasureSlip,
    loadMeasureEmailRecipients,
    markMeasuresEmailSent,
    recordMeasureEmailHistory,
    exportPdfFilename,
    slipPdfFilename,
    emailDisplayDate,
    sharedMeasureEmailContext,
    buildPigeageEmailSubject,
    buildExportEmailBody,
    buildSlipEmailBody,
  } = context;

    async function handleMeasurePdfExport(req, res) {
      const ids = parseMeasureIds(req.query.ids || req.body?.ids);
      const rows = await loadMeasureListRows(req.user, { ids });
    
      if (!rows.length) {
        return renderErrorPage(req, res, 404, { message: 'Aucune mesure a exporter.' });
      }
    
      const pdf = createMeasuresPdf(rows, {
        user: req.user,
        title: 'Liste des mesures',
        includePrices: isInternalAccount(req.user),
      });
      const filename = exportPdfFilename(rows);
    
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(pdf);
    }
    

    async function handleMeasureSlipPdf(req, res) {
      const id = Number.parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant mesure invalide' });
      }
    
      const isPreviousMeasurePdf = req.query?.previous === '1' && isInternalAccount(req.user);
      const measure = await loadMeasureSlip(id, req.user, {
        ignoreUserScope: isPreviousMeasurePdf,
      });
      if (!measure) {
        return renderErrorPage(req, res, 404, { message: 'Mesure introuvable.' });
      }
    
      const pdf = createMeasureSlipPdf(measure, { user: req.user });
      const filename = slipPdfFilename(id);
    
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(pdf);
    }
    

    async function handleMeasureEmailExport(req, res) {
      const ids = parseMeasureIds(req.body?.ids || req.query.ids);
      const rows = await loadMeasureListRows(req.user, { ids });
    
      if (!rows.length) {
        return renderErrorPage(req, res, 404, { message: 'Aucune mesure a envoyer.' });
      }
    
      const requestedRecipientRaw = String(req.body?.to || '').trim();
      const requestedRecipients = splitEmailList(requestedRecipientRaw);
    
      if (requestedRecipientRaw && !requestedRecipients.length) {
        return renderErrorPage(req, res, 400, {
          message: 'Aucun destinataire email valide.',
        });
      }
    
      const recipients = requestedRecipients.length
        ? requestedRecipients
        : await loadMeasureEmailRecipients(req.user, ids);
    
      if (!recipients.length) {
        return renderErrorPage(req, res, 400, {
          message: 'Aucun destinataire email trouve pour cette selection.',
        });
      }
    
      const filename = exportPdfFilename(rows);
      const pdf = createMeasuresPdf(rows, {
        user: req.user,
        title: 'Liste des mesures',
        includePrices: isAdminRole(req.user),
      });
      const subject = req.body?.subject || buildPigeageEmailSubject(sharedMeasureEmailContext(rows), {
        count: rows.length,
        plural: rows.length > 1,
      });
      const text = req.body?.message || buildExportEmailBody(rows, req.user);
    
      try {
        const result = await sendMail({
          to: recipients,
          subject,
          text,
          attachments: [{
            filename,
            mimeType: 'application/pdf',
            content: pdf,
          }],
        });
    
        if (result.rejected?.length) {
          console.warn(`Email envoye avec ${result.rejected.length} destinataire(s) refuse(s).`);
        }
    
        const deliveredRecipients = result.accepted?.length ? result.accepted : addRequiredRecipient(recipients);
    
        await markMeasuresEmailSent(rows.map((row) => row.id).filter(Boolean));
        await recordMeasureEmailHistory(rows.map((row) => row.id).filter(Boolean), {
          type: 'Liste des mesures',
          subject,
          recipients: deliveredRecipients,
          author: currentUserAuthorName(req.user),
        });
    
        return res.json({
          success: true,
          sentTo: result.accepted?.length || recipients.length,
        });
      } catch (error) {
        console.error("Impossible d'envoyer l'email:", error);
        return renderErrorPage(req, res, error.code === 'SMTP_CONFIG_MISSING' ? 400 : 500, {
          message: error.publicMessage || "Impossible d'envoyer l'email.",
        });
      }
    }
    

    async function handleMeasureSlipEmail(req, res) {
      const id = Number.parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant mesure invalide' });
      }
    
      const measure = await loadMeasureSlip(id, req.user);
      if (!measure) {
        return renderErrorPage(req, res, 404, { message: 'Mesure introuvable.' });
      }
    
      const requestedRecipientRaw = String(req.body?.to || '').trim();
      const requestedRecipients = splitEmailList(requestedRecipientRaw);
    
      if (requestedRecipientRaw && !requestedRecipients.length) {
        return renderErrorPage(req, res, 400, {
          message: 'Aucun destinataire email valide.',
        });
      }
    
      const recipients = requestedRecipients.length
        ? requestedRecipients
        : await loadMeasureEmailRecipients(req.user, [id]);
    
      if (!recipients.length) {
        return renderErrorPage(req, res, 400, {
          message: 'Aucun destinataire email trouvé pour cette mesure.',
        });
      }
    
      const filename = slipPdfFilename(id);
      const pdf = createMeasureSlipPdf(measure, { user: req.user });
      const subject = req.body?.subject || buildPigeageEmailSubject(measure);
      const text = req.body?.message || buildSlipEmailBody(measure, req.user);
    
      try {
        const result = await sendMail({
          to: recipients,
          subject,
          text,
          attachments: [{
            filename,
            mimeType: 'application/pdf',
            content: pdf,
          }],
        });
    
        if (result.rejected?.length) {
          console.warn(`Bon envoye avec ${result.rejected.length} destinataire(s) refuse(s).`);
        }
    
        const deliveredRecipients = result.accepted?.length ? result.accepted : addRequiredRecipient(recipients);
    
        await markMeasuresEmailSent([id]);
        await recordMeasureEmailHistory([id], {
          type: `Mesure - Bon de Pigeage - ${emailDisplayDate(measure.date)}`,
          subject,
          recipients: deliveredRecipients,
          author: currentUserAuthorName(req.user),
        });
    
        return res.json({
          success: true,
          sentTo: result.accepted?.length || recipients.length,
        });
      } catch (error) {
        console.error("Impossible d'envoyer le bon par email:", error);
        return renderErrorPage(req, res, error.code === 'SMTP_CONFIG_MISSING' ? 400 : 500, {
          message: error.publicMessage || "Impossible d'envoyer le bon par email.",
        });
      }
    }
    

    async function renderMeasureList(req, res) {
      const isAdminList = isAdminRole(req.user);
      const canManageMeasureActions = isAdminList || isInternalStandardUser(req.user);
      const canViewMeasureSlip = Boolean(req.user);
      const canShowListBackLink = isAdminList || isInternalAccount(req.user);
      const mesures = await loadMeasureListRows(req.user);
    
      renderWithLayout(res, 'pages/list', {
        title: 'Liste des mesures',
        mesures,
        isAdminList,
        canManageMeasureActions,
        canViewMeasureSlip,
        canShowListBackLink,
        stylesheets: ['/css/list.css'],
        layoutClass: 'app-wrapper list-app',
        page: {
          title: 'Liste des mesures',
          description: 'Liste des mesures.',
          columns: [],
          rows: [],
        },
      });
    }


    async function renderNewMeasureForm(req, res) {
      const defaultMeasureDate = todayIsoDate();
      const options = await loadMeasureFormOptions(req.user, {
        referenceDate: defaultMeasureDate,
      });

      renderWithLayout(res, 'pages/mesure-form', {
        title: 'Nouvelle mesure',
        stylesheets: ['/css/mesure-form.css'],
        options,
        measure: {
          date: defaultMeasureDate,
          auteur_tracage: req.user?.name || '',
          port_facture: 'arrive',
          marchandises: [{ nom: '', poids: '', bon_livraison: '' }],
          affreteurIds: [],
          enfoncements: {},
          photos: [],
        },
        actionUrl: '/mesures',
        submitLabel: 'Enregistrer la mesure',
      });
    }

    async function renderEditMeasureForm(req, res) {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) return res.redirect('/list');

      try {
        const measure = await loadMeasureForForm(id, req.user);
        if (!measure) return res.redirect('/list');
        const options = await loadMeasureFormOptions(req.user, {
          referenceDate: measure.date,
          excludeMeasureId: id,
        });

        return renderWithLayout(res, 'pages/mesure-form', {
          title: 'Modifier une mesure',
          stylesheets: ['/css/mesure-form.css'],
          options,
          measure,
          actionUrl: '/mesures/' + id,
          submitLabel: 'Enregistrer les modifications',
          isEditing: true,
        });
      } catch (error) {
        return handleMutationError(req, res, 'Impossible de charger la mesure', error);
      }
    }

    async function createMeasure(req, res) {
      try {
        await saveMeasure(req.body || {}, req.user);
        if (wantsJson(req)) {
          return res.json({ success: true });
        }
        return res.redirect('/list');
      } catch (error) {
        return handleMutationError(req, res, "Impossible d'enregistrer la mesure", error);
      }
    }

    async function updateMeasure(req, res) {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant mesure invalide' });
      }

      try {
        if (!(await canAccessMeasure(req.user, id))) {
          return renderErrorPage(req, res, 404, { message: 'Mesure introuvable' });
        }

        await saveMeasure(req.body || {}, req.user, id);
        if (wantsJson(req)) {
          return res.json({ success: true });
        }
        return res.redirect('/list');
      } catch (error) {
        return handleMutationError(req, res, 'Impossible de modifier la mesure', error);
      }
    }

    async function validateMeasure(req, res) {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant mesure invalide' });
      }

      try {
        if (!(await canAccessMeasure(req.user, id))) {
          return renderErrorPage(req, res, 404, { message: 'Mesure introuvable' });
        }

        const validee = checkboxValue(req.body?.validee) ? 1 : 0;
        await measureRepository.updateMeasureValidation(id, validee);
        return res.json({ success: true, validee: Boolean(validee) });
      } catch (error) {
        return handleMutationError(req, res, 'Impossible de changer la validation', error);
      }
    }

    async function deleteMeasure(req, res) {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant mesure invalide' });
      }

      try {
        if (!(await canAccessMeasure(req.user, id))) {
          return renderErrorPage(req, res, 404, { message: 'Mesure introuvable' });
        }

        const deletedRows = await deleteMeasureWithChildren(id);
        if (!deletedRows) {
          return renderErrorPage(req, res, 404, { message: 'Mesure introuvable' });
        }
        return res.sendStatus(200);
      } catch (error) {
        return handleMutationError(req, res, 'Impossible de supprimer la mesure', error);
      }
    }

  return {
    handleMeasurePdfExport,
    handleMeasureSlipPdf,
    handleMeasureEmailExport,
    handleMeasureSlipEmail,
    renderMeasureList,
    renderNewMeasureForm,
    renderEditMeasureForm,
    createMeasure,
    updateMeasure,
    validateMeasure,
    deleteMeasure,
  };
};
