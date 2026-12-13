(function initContextMenuFix() {
    const PAD = 12;
    let isPositioning = false;

    function isInsideContextMenu(target) {
        if (!target || !target.closest) return false;
        return Boolean(target.closest('#contextMenu'));
    }

    function showMenuElement(menu) {
        if (!menu) return;
        menu.style.display = 'block';
        menu.style.visibility = 'visible';
        menu.style.opacity = '1';
        menu.style.pointerEvents = 'auto';
        menu.style.position = 'fixed';
        menu.style.zIndex = '99999';
        menu.classList.add('open', 'show', 'visible');
    }

    function hideMenuElement(menu) {
        if (!menu) return;
        menu.style.display = 'none';
        menu.style.visibility = 'hidden';
        menu.style.pointerEvents = 'none';
        menu.classList.remove('open', 'show', 'visible', 'active');
    }

    function positionMenuOnce(menu, clientX, clientY) {
        if (!menu || isPositioning) return;
        isPositioning = true;

        try {
            showMenuElement(menu);
            menu.style.maxHeight = 'calc(100vh - 24px)';
            menu.style.overflowY = 'auto';
            menu.style.boxSizing = 'border-box';

            menu.style.visibility = 'hidden';
            menu.style.left = '0px';
            menu.style.top = '0px';

            const rect = menu.getBoundingClientRect();
            const vw = window.innerWidth || document.documentElement.clientWidth;
            const vh = window.innerHeight || document.documentElement.clientHeight;

            const baseX = typeof clientX === 'number' && Number.isFinite(clientX) ? clientX : vw / 2;
            const baseY = typeof clientY === 'number' && Number.isFinite(clientY) ? clientY : vh / 2;

            let left = baseX;
            let top = baseY;

            if (left + rect.width > vw - PAD) {
                left = vw - rect.width - PAD;
            }
            if (left < PAD) {
                left = PAD;
            }

            if (top + rect.height > vh - PAD) {
                top = vh - rect.height - PAD;
            }
            if (top < PAD) {
                top = PAD;
            }

            menu.style.left = Math.round(left) + 'px';
            menu.style.top = Math.round(top) + 'px';
            menu.style.visibility = 'visible';
        } finally {
            isPositioning = false;
        }
    }

    document.addEventListener(
        'contextmenu',
        function (event) {
            if (isInsideContextMenu(event.target)) {
                event.preventDefault();
                return;
            }

            const card = event.target && event.target.closest ? event.target.closest('.node-card') : null;
            if (!card) return;

            event.preventDefault();
            const menu = document.getElementById('contextMenu');
            if (!menu) return;

            const x = event.clientX;
            const y = event.clientY;

            positionMenuOnce(menu, x, y);
            setTimeout(function () {
                const currentMenu = document.getElementById('contextMenu');
                if (currentMenu) {
                    positionMenuOnce(currentMenu, x, y);
                }
            }, 0);
        },
        true
    );

    document.addEventListener(
        'click',
        function (event) {
            const menu = document.getElementById('contextMenu');
            if (!menu) return;

            if (isInsideContextMenu(event.target)) {
                setTimeout(function () {
                    const currentMenu = document.getElementById('contextMenu');
                    if (currentMenu) {
                        hideMenuElement(currentMenu);
                    }
                }, 50);
                return;
            }

            hideMenuElement(menu);
        },
        false
    );

    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
            const menu = document.getElementById('contextMenu');
            hideMenuElement(menu);
        }
    });
})();
