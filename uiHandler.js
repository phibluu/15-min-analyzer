// define UI object references
const statusText = document.querySelector('#status');
const pinButton = document.querySelector('#pin-mode');
const pathwayWindow = document.querySelector('#pathway-window');
const pathwayContent = document.querySelector('#pathway-content');
const weatherControl = document.querySelector('#weather-control');
const weatherToggle = document.querySelector('#weather-toggle');
const weatherLabel = document.querySelector('#weather-label');
const weatherMenu = document.querySelector('#weather-menu');
const weatherIcon = document.querySelector('#weather-icon');

// loading screen constants
const loadingScreen = document.querySelector('#loading-screen');
const logoAnimationMs = 1050;
const pageOpenedAt = performance.now();

// only chromium supports "liquid", check if its supported
if (navigator.userAgentData) {
    document.body.classList.add('liquid');
}

let placingPin = false;
let glowAnimationsRemaining = 0;

// PIN MODE

function animateGlow(className) {
    document.body.classList.remove('pin-activating', 'pin-deactivating');
    glowAnimationsRemaining = 8;
    void document.body.offsetWidth;
    document.body.classList.add(className);
}

function activatePinMode() {
    placingPin = true;
    document.body.classList.add('pin-mode');
    statusText.textContent = 'Click anywhere to place a pin';
    animateGlow('pin-activating');
}

function deactivatePinMode() {
    placingPin = false;
    document.body.classList.remove('pin-mode', 'pin-activating');
    animateGlow('pin-deactivating');
}

pinButton.addEventListener('click', () => {
    if (placingPin) {
        deactivatePinMode();
        statusText.textContent = '';
    } else {
        activatePinMode();
    }
});

// called by map.js when the map is clicked but is NOT dragging
function handleMapClick(world) {
    if (!placingPin) {
        return;
    }

    deactivatePinMode();
    runSearch(nearestNode(world.x, world.y));
    showResults();
    statusText.textContent = 'Pin placed.';
}

document.body.addEventListener('animationend', (event) => {
    const isGlowIn = event.animationName.startsWith('glow-in') && document.body.classList.contains('pin-activating');
    const isGlowOut = event.animationName.startsWith('glow-out') && document.body.classList.contains('pin-deactivating');

    if (isGlowIn || isGlowOut) {
        glowAnimationsRemaining -= 1;
        if (glowAnimationsRemaining === 0) {
            document.body.classList.remove('pin-activating', 'pin-deactivating');
        }
    }
});

// WEATHER MENU

function setWeatherOpen(isOpen) {
    weatherControl.classList.toggle('is-open', isOpen);
    weatherToggle.setAttribute('aria-expanded', String(isOpen));
    weatherMenu.setAttribute('aria-hidden', String(!isOpen));
}

weatherControl.addEventListener('pointerenter', () => setWeatherOpen(true));
weatherControl.addEventListener('pointerleave', () => setWeatherOpen(false));
weatherControl.addEventListener('focusin', () => setWeatherOpen(true));
weatherControl.addEventListener('focusout', (event) => {
    if (!weatherControl.contains(event.relatedTarget) && !weatherControl.matches(':hover')) {
        setWeatherOpen(false);
    }
});
weatherToggle.addEventListener('click', () => setWeatherOpen(true));

weatherMenu.addEventListener('click', (event) => {
    const option = event.target.closest('.weather-option');
    if (!option) {
        return;
    }

    document.querySelectorAll('.weather-option').forEach((item) => {
        item.setAttribute('aria-selected', String(item === option));
    });

    weather = option.textContent.trim();  // 'Sun', 'Rain' or 'Snow'
    weatherLabel.textContent = weather;
    weatherIcon.innerHTML = option.querySelector('.icon').outerHTML;
    weatherToggle.focus();
    setWeatherOpen(false);

    // weather changes walking times, so redo the search for the current pin
    if (search.startNode >= 0) {
        runSearch(search.startNode);
        showResults();
    }
});

document.addEventListener('pointerdown', (event) => {
    if (!weatherControl.contains(event.target)) {
        setWeatherOpen(false);
    }
});

document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && weatherControl.classList.contains('is-open')) {
        setWeatherOpen(false);
        weatherToggle.focus();
    }
});

// RESULTS PANEL

function escapeHtml(text) {
    return text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

function showResults() {
    const rows = Object.entries(categories).map(([key, category]) => {
        const result = search.results[key];

        if (!result) {
            return `
                <div class="result menu-row is-missing" style="--colour: ${category.colour}">
                    <span class="result-dot"></span>
                    <span class="result-text">
                        <strong>${category.label}</strong>
                        <span>None within walking range</span>
                    </span>
                    <span class="result-minutes">${zeroScoreMinutes}+ min</span>
                </div>`;
        }

        const name = escapeHtml(result.service.name || `Unnamed ${category.label.toLowerCase()}`);
        const minutes = Math.max(1, Math.round(result.seconds / 60));

        return `
            <button class="result menu-row" type="button" data-category="${key}" style="--colour: ${category.colour}">
                <span class="result-dot"></span>
                <span class="result-text">
                    <strong>${category.label}</strong>
                    <span title="${name}">${name}</span>
                </span>
                <span class="result-minutes">${minutes} min</span>
            </button>`;
    });

    pathwayContent.innerHTML = `
        <p class="score"><b>${search.score}</b>/100</p>
        <p class="score-note">Score assumes good weather · times shown ${weatherModes[weather].description}</p>
        ${rows.join('')}`;

    pathwayWindow.classList.add('is-visible');
    pathwayWindow.setAttribute('aria-hidden', 'false');
    draw();
}

// clicking a result zooms the map to that route
pathwayContent.addEventListener('click', (event) => {
    const button = event.target.closest('.result[data-category]');
    if (button) {
        zoomToPath(search.results[button.dataset.category].path);
    }
});