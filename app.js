function renderCurrentTree() {
    const diagramEl = document.getElementById('treeDiagram');
    if (!diagramEl) return;

    try {
        if (typeof drawExactTree === 'function') {
            diagramEl.innerHTML = drawExactTree(
                currentPeopleMap || {},
                currentRelationships || [],
                currentUnions || []
            );
        }
    } catch (err) {
        console.error('[renderCurrentTree] drawExactTree error:', err);
        diagramEl.innerHTML = '<div style="padding:16px; color:#dc2626; font-weight:700;">שגיאה בציור התרשים — בדקי את ה-Console.</div>';
    }

    if (window.activeSearchHighlightPersonId && typeof highlightSearchedCardInDom === 'function') {
        try {
            highlightSearchedCardInDom(window.activeSearchHighlightPersonId);
        } catch (err) {
            console.error('[renderCurrentTree] highlight error:', err);
        }
    }

    if (typeof window.updateFloatingGenerationBadge === 'function') {
        requestAnimationFrame(window.updateFloatingGenerationBadge);
    }
}
