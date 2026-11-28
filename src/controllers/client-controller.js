module.exports = function createClientController(context) {
  const {
    clientRepository,
    withTransaction,
    hashPassword,
    CLIENT_EMAIL_COLUMNS,
    CLIENT_BON_EMAIL_COLUMNS,
    CLIENT_WEIGHT_DECIMAL_COLUMN,
    renderWithLayout,
    renderErrorPage,
    handleMutationError,
    sendMutationSuccess,
    createValidationError,
    emailListFromRow,
    ensureClientWeightDecimalColumn,
    ensureClientConnectionColumnsOptional,
    emailColumnValues,
    loadClientTariffsForClientIds,
    replaceClientTariffs,
    buildClientFromBody,
    validateClient,
    explainClientMutationError,
    updateClientInDatabase,
    loadPortNames,
    firstExistingColumn,
  } = context;

    async function renderClientsPage(req, res) {
      try {
        await ensureClientWeightDecimalColumn();
        const clientRows = await clientRepository.findAllClients();
        const tariffsByClient = await loadClientTariffsForClientIds(clientRows.map((client) => client.id));
        clientRows.forEach((client) => {
          client.tariffs = tariffsByClient.get(client.id) || [];
          client.emails = emailListFromRow(client, CLIENT_EMAIL_COLUMNS);
        });
        const portRows = await loadPortNames();

        renderWithLayout(res, 'pages/clients', {
          title: 'Clients',
          clients: clientRows,
          ports: portRows,
          stylesheets: ['/css/clients.css'],
        });
      } catch (err) {
        renderWithLayout(res, 'pages/clients', {
          title: 'Clients',
          clients: [],
          ports: [],
          stylesheets: ['/css/clients.css'],
        });
      }
    }

    async function createClient(req, res) {
      const client = buildClientFromBody(req.body || {});
      const validationError = validateClient(client, { action: 'enregistré' });

      if (validationError) {
        return renderErrorPage(req, res, 400, { message: validationError });
      }

      try {
        await ensureClientWeightDecimalColumn();
        await ensureClientConnectionColumnsOptional();
        const passwordColumn = await firstExistingColumn('clients', ['password', 'mot_de_passe', 'password_hash']);
        if (client.password && !passwordColumn) {
          throw createValidationError('La colonne de mot de passe client est introuvable.');
        }
        const emailFields = await emailColumnValues('clients', CLIENT_EMAIL_COLUMNS, client.emails);
        const bonEmailFields = await emailColumnValues('clients', CLIENT_BON_EMAIL_COLUMNS, [client.emailBon]);

        const columns = [
          'nom',
          'contact',
          'adresse',
          'telephone',
          ...emailFields.columns,
          ...bonEmailFields.columns,
          'numero_tva',
          'code_facturation',
          'facture_par_email',
          CLIENT_WEIGHT_DECIMAL_COLUMN,
          'logo_base64',
          'login',
        ];
        const values = [
          client.name,
          client.contact,
          client.contactAddress,
          client.phone,
          ...emailFields.values,
          ...bonEmailFields.values,
          client.vatNumber,
          client.billingCode,
          client.invoiceByEmail ? 1 : 0,
          client.preserveWeightDecimals ? 1 : 0,
          client.logoData,
          client.loginIdentifier || null,
        ];

        if (passwordColumn) {
          columns.push(passwordColumn);
          values.push(client.password ? hashPassword(client.password) : null);
        }

        await withTransaction(async (connection) => {
          const clientId = await clientRepository.insertClient(columns, values, connection);
          await replaceClientTariffs(connection, clientId, client.tariffs);
        });
        return sendMutationSuccess(req, res, '/clients');
      } catch (error) {
        return handleMutationError(
          req,
          res,
          explainClientMutationError(error, "Impossible d'enregistrer le client"),
          error,
        );
      }
    }

    async function updateClientJson(req, res) {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant client invalide' });
      }

      const client = buildClientFromBody(req.body || {});
      const validationError = validateClient(client, { action: 'modifié' });
      if (validationError) {
        return renderErrorPage(req, res, 400, { message: validationError });
      }

      try {
        await withTransaction(async (connection) => {
          await updateClientInDatabase(id, client, connection);
          await replaceClientTariffs(connection, id, client.tariffs);
        }, { beforeBegin: (connection) => ensureClientWeightDecimalColumn(connection) });
        return res.json({ success: true });
      } catch (error) {
        return handleMutationError(
          req,
          res,
          explainClientMutationError(error, 'Impossible de modifier le client'),
          error,
        );
      }
    }

    async function updateClient(req, res) {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant client invalide' });
      }

      const client = buildClientFromBody(req.body || {});
      const validationError = validateClient(client, { action: 'modifié' });
      if (validationError) {
        return renderErrorPage(req, res, 400, { message: validationError });
      }

      try {
        await withTransaction(async (connection) => {
          await updateClientInDatabase(id, client, connection);
          await replaceClientTariffs(connection, id, client.tariffs);
        }, { beforeBegin: (connection) => ensureClientWeightDecimalColumn(connection) });
        return sendMutationSuccess(req, res, '/clients');
      } catch (error) {
        return handleMutationError(
          req,
          res,
          explainClientMutationError(error, 'Impossible de modifier le client'),
          error,
        );
      }
    }

    async function deleteClient(req, res) {
      const id = parseInt(req.params.id, 10);
      if (Number.isNaN(id)) {
        return renderErrorPage(req, res, 400, { message: 'Identifiant client invalide' });
      }

      try {
        await clientRepository.deleteClient(id);
        return res.sendStatus(200);
      } catch (error) {
        return handleMutationError(req, res, 'Impossible de supprimer le client', error);
      }
    }

  return {
    renderClientsPage,
    createClient,
    updateClientJson,
    updateClient,
    deleteClient,
  };
};
