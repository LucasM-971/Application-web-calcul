module.exports = function createJaugeController(context) {
  const {
    RECUEIL_JAUGE_XLSX_HREF,
    RECUEIL_JAUGE_XLSX_PATH,
    renderWithLayout,
    loadJaugeSheetNames,
    resolveJaugeSheetName,
    loadJaugeSheet,
    renderJaugeExcelHtml,
    renderErrorPage,
  } = context;

    async function renderJaugePage(req, res) {
      const jaugeSheetNames = await loadJaugeSheetNames();
      const selectedSheetName = resolveJaugeSheetName(req.query.sheet, jaugeSheetNames);
      const jaugeSheet = await loadJaugeSheet(selectedSheetName);

      renderWithLayout(res, 'pages/recueil-jauge', {
        title: 'Recueil jauge',
        jaugeGrid: jaugeSheet.rows,
        columnHeaders: jaugeSheet.columnHeaders,
        jaugeSheetNames,
        selectedSheetName,
        tableVariant: jaugeSheet.variant,
        excelHref: RECUEIL_JAUGE_XLSX_HREF,
      });
    }

    function downloadJaugeXlsx(req, res) {
      return res.download(RECUEIL_JAUGE_XLSX_PATH, 'recueil-jauge.xlsx', (error) => {
        if (!error) return;
        console.error('Impossible de telecharger le recueil de jauge:', error);
        if (!res.headersSent) {
          renderErrorPage(req, res, 404, { message: 'Fichier recueil de jauge introuvable.' });
        }
      });
    }

    async function exportJaugeXls(req, res) {
      const jaugeSheetNames = await loadJaugeSheetNames();
      const selectedSheetName = resolveJaugeSheetName(req.query.sheet, jaugeSheetNames);
      const jaugeSheet = await loadJaugeSheet(selectedSheetName);
      res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="recueil-jauge-' + selectedSheetName.replace(/\s+/g, '-') + '.xls"');
      res.send(renderJaugeExcelHtml(jaugeSheet.rows, jaugeSheet.columnHeaders));
    }

  return {
    renderJaugePage,
    downloadJaugeXlsx,
    exportJaugeXls,
  };
};
