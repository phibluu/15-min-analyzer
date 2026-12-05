// CONSTANTS

const cellSize = 512;
const canvas = document.getElementById('map');
const context = canvas.getContext('2d');

const startPoint = { x: 5073, y: 4829 };

const theme = {
    land:  '#2b3242',
    water: '#10284a',
    green: '#2a4440',
    footPath:  { color: '#3a4357', width: 1 },
    minorRoad: { color: '#4a5470', width: 2 },
    majorRoad: { color: '#6b7aa1', width: 3 },
};

const labelStyles = {
    large: { font: '600 15px Inter, system-ui, sans-serif', color:'rgba(255, 255, 255, 0.85)'},
};

const flagStairs = 1;
const flagIndoors = 2;
const flagMajorRd = 4;
const flagMinorRd = 8;

// CAMERA, ZOOM, DRAG PROPERTIES
const maxZoom = 4;
const zoomSpeed = 0.002;
const showFootPathsAbove = 0.6;
const showMinorRoadsAbove = 0.25;
const showServicesAbove = 0.8;

let isDragging = false;
let dragDistance = 0;
let lastMouseX = 0;
let lastMouseY = 0;

const smoothingFactor = 0.3;

let velocityX = 0;
let velocityY = 0;
let lastMoveTime = 0;
const glideTimeout = 50;
const cameraFriction = 0.92;

// ROUTE ANIMATION CONSTANTS

const routeDrawMs = 600;
const dotDelayMs = 450;
const dotPopMs = 300;


// ESSENTIAL CONSTANTS

let pixelRatio = window.devicePixelRatio || 1;

let data, columns, rows, grid;

const camera = { x: 0, y: 0, zoom: 1 };

const target = { x: 0, y: 0, zoom: 1 };

const zoomAnchor = { x: 0, y: 0 };

let firstColumn, lastColumn, firstRow, lastRow;

// SETUP

async function init() {
    data = mapData;
    columns = Math.ceil(data.meta.width / cellSize);
    rows = Math.ceil(data.meta.height / cellSize);

    grid = Array.from({ length: rows }, () => Array.from({ length: columns }, () => []));

    for (const edge of data.edges) {
        const [ax, ay] = data.nodes[edge[0]];
        const [bx, by] = data.nodes[edge[1]];

        const minRow = Math.floor(Math.min(ay, by) / cellSize);
        const maxRow = Math.floor(Math.max(ay, by) / cellSize);
        const minColumn = Math.floor(Math.min(ax, bx) / cellSize);
        const maxColumn = Math.floor(Math.max(ax, bx) / cellSize);

        for (let i = minRow; i <= maxRow; i++) {
            for (let j = minColumn; j <= maxColumn; j++) {
                grid[i][j].push(edge);
            }
        }
    }

    addBounds(data.water);
    addBounds(data.green);

    buildGraph();

    camera.x = startPoint.x - innerWidth / 2;
    camera.y = startPoint.y - innerHeight / 2;
    target.x = camera.x;
    target.y = camera.y;
    
    resize();
    hideLoadingScreen();
    animate();
}

function getViewWidth()  { 
    return innerWidth / camera.zoom; 
}

function getViewHeight() {
    return innerHeight / camera.zoom;
}

function screenToWorld(screenX, screenY) {
    return {
        x: camera.x + screenX / camera.zoom,
        y: camera.y + screenY / camera.zoom,
    };
}

function addBounds(polygons) {
    for (const polygon of polygons) {
        const outline = polygon[0];
        const xs = outline.map(point => point[0]);
        const ys = outline.map(point => point[1]);

        polygon.minX = Math.min(...xs);
        polygon.maxX = Math.max(...xs);
        polygon.minY = Math.min(...ys);
        polygon.maxY = Math.max(...ys);
    }
}

// FLAGS

function hasFlag(flags, flag) {
    return (flags & flag) !== 0;
}

function isMajorRoad(flags) {
    return hasFlag(flags, flagMajorRd);
}

function isMinorRoad(flags) {
    return hasFlag(flags, flagMinorRd);
}

function isFootPath(flags) {
    return !isMajorRoad(flags) && !isMinorRoad(flags);
}

function hideLoadingScreen() {
    const timeSinceOpen = performance.now() - pageOpenedAt;
    const logoTimeLeft = Math.max(0, logoAnimationMs - timeSinceOpen);

    setTimeout(() => {
        loadingScreen.classList.add('is-hidden');
    }, logoTimeLeft);
}

// DRAWING

function draw() {
    context.fillStyle = theme.land;
    context.fillRect(0, 0, canvas.width, canvas.height);

    context.save();
    context.scale(pixelRatio, pixelRatio);
    context.scale(camera.zoom, camera.zoom);
    context.translate(-camera.x, -camera.y);
    context.lineCap = 'round';

    firstColumn = Math.max(0, Math.floor(camera.x / cellSize));
    lastColumn  = Math.min(columns - 1, Math.floor((camera.x + getViewWidth()) / cellSize));
    firstRow    = Math.max(0, Math.floor(camera.y / cellSize));
    lastRow     = Math.min(rows - 1, Math.floor((camera.y + getViewHeight()) / cellSize));

    drawPolygons(data.green, theme.green);
    drawPolygons(data.water, theme.water);

    if (camera.zoom >= showFootPathsAbove) {
        drawRoads(theme.footPath, isFootPath);
    } 
    
    if (camera.zoom >= showMinorRoadsAbove) {
        drawRoads(theme.minorRoad, isMinorRoad);
    }

    drawRoads(theme.majorRoad, isMajorRoad);

    if (camera.zoom >= showServicesAbove) {
        drawServiceDots();
    }

    drawRoutes();
    drawPin();

    context.restore();

    drawLabels();
}

function drawRoads(style, matchesClass) {
    context.strokeStyle = style.color;
    context.lineWidth = style.width / camera.zoom;
    context.beginPath();

    for (let i = firstRow; i <= lastRow; i++) {
        for (let j = firstColumn; j <= lastColumn; j++) {
            for (const [a, b, length, flags] of grid[i][j]) {
                if (!matchesClass(flags)) {
                    continue;
                }

                context.moveTo(data.nodes[a][0], data.nodes[a][1]);
                context.lineTo(data.nodes[b][0], data.nodes[b][1]);
            }
        }
    }

    context.stroke();
}

function drawPolygons(polygons, color) {
    context.fillStyle = color;
    context.beginPath();

    for (const polygon of polygons) {
        if (!isOnScreen(polygon)) {
            continue;
        }

        for (const ring of polygon) {
            context.moveTo(ring[0][0], ring[0][1]);

            for (const [x, y] of ring) {
                context.lineTo(x, y);
            }
        }
    }

    context.fill('evenodd');
}

function drawServiceDots() {
    const radius = 3 / camera.zoom;

    for (const [key, category] of Object.entries(categories)) {
        context.fillStyle = category.colour;
        context.beginPath();

        for (const service of data.services) {
            if (service.cat !== key) {
                continue;
            }

            const [x, y] = data.nodes[service.nodes[0]];
            const isOffScreen = x < camera.x || x > camera.x + getViewWidth() ||
                                y < camera.y || y > camera.y + getViewHeight();
            if (isOffScreen) {
                continue;
            }

            context.moveTo(x + radius, y);
            context.arc(x, y, radius, 0, Math.PI * 2);
        }

        context.fill();
    }
}

function drawRoutes() {
    const lineProgress = easeOutCubic(animationProgress(0, routeDrawMs));
    const dotProgress = easeOutBack(animationProgress(dotDelayMs, dotPopMs));

    context.lineJoin = 'round';

    for (const [key, result] of Object.entries(search.results)) {
        context.beginPath();
        tracePartialPath(result.path, lineProgress);

        context.strokeStyle = theme.land;
        context.lineWidth = 8 / camera.zoom;
        context.stroke();

        context.strokeStyle = categories[key].colour;
        context.lineWidth = 4.5 / camera.zoom;
        context.stroke();

        if (dotProgress <= 0) {
            continue;
        }

        const [x, y] = data.nodes[result.node];
        const radius = (7 / camera.zoom) * dotProgress;

        context.beginPath();
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.fillStyle = categories[key].colour;
        context.fill();
        context.strokeStyle = '#ffffff';
        context.lineWidth = (2 / camera.zoom) * dotProgress;
        context.stroke();
    }
}

function drawPin() {
    if (search.startNode < 0) {
        return;
    }

    const [x, y] = data.nodes[search.startNode];

    context.beginPath();
    context.arc(x, y, 10 / camera.zoom, 0, Math.PI * 2);
    context.fillStyle = '#b94a48';
    context.fill();
    context.strokeStyle = '#ffffff';
    context.lineWidth = 3 / camera.zoom;
    context.stroke();
}

function zoomToPath(path) {
    const xs = path.map((node) => data.nodes[node][0]);
    const ys = path.map((node) => data.nodes[node][1]);
    const padding = 120;

    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    const zoomToFitWidth = (innerWidth - 2 * padding) / Math.max(maxX - minX, 1);
    const zoomToFitHeight = (innerHeight - 2 * padding) / Math.max(maxY - minY, 1);

    target.zoom = clamp(Math.min(zoomToFitWidth, zoomToFitHeight), minZoom(), maxZoom);
    target.x = (minX + maxX) / 2 - innerWidth / 2 / target.zoom;
    target.y = (minY + maxY) / 2 - innerHeight / 2 / target.zoom;
    clampTarget();

    zoomAnchor.x = ((minX + maxX) / 2 - camera.x) * camera.zoom;
    zoomAnchor.y = ((minY + maxY) / 2 - camera.y) * camera.zoom;
}

function drawLabels() {
    const drawnBoxes = [];  // screen areas already taken by a label

    context.save();
    context.scale(pixelRatio, pixelRatio);
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.letterSpacing = '0.08em';
    context.lineJoin = 'round';

    for (const label of data.labels) {
        if (label.size !== 'large') {
            continue;  // only district names like East York
        }

        const screenX = (label.x - camera.x) * camera.zoom;
        const screenY = (label.y - camera.y) * camera.zoom;

        if (!isOnScreenPx(screenX, screenY, 100)) {
            continue;
        }

        const style = labelStyles[label.size];
        const text = label.name.toUpperCase();
        context.font = style.font;

        const box = labelBox(text, screenX, screenY);

        if (overlapsAny(box, drawnBoxes)) {
            continue;
        }

        drawnBoxes.push(box);

        context.strokeStyle = theme.land;
        context.lineWidth = 3;
        context.strokeText(text, screenX, screenY);

        context.fillStyle = style.color;
        context.fillText(text, screenX, screenY);
    }

    context.restore();
}

function tracePartialPath(path, fraction) {
    const points = path.map((node) => data.nodes[node]);

    let totalLength = 0;
    for (let i = 1; i < points.length; i++) {
        totalLength += distanceBetween(points[i - 1], points[i]);
    }

    let lengthLeft = totalLength * fraction;
    context.moveTo(points[0][0], points[0][1]);

    for (let i = 1; i < points.length; i++) {
        const [startX, startY] = points[i - 1];
        const [endX, endY] = points[i];
        const segmentLength = distanceBetween(points[i - 1], points[i]);

        if (segmentLength >= lengthLeft) {
            const t = segmentLength > 0 ? lengthLeft / segmentLength : 0;
            context.lineTo(startX + (endX - startX) * t, startY + (endY - startY) * t);
            return;
        }

        context.lineTo(endX, endY);
        lengthLeft -= segmentLength;
    }
}

function labelBox(text, centerX, centerY) {
    const halfWidth = context.measureText(text).width / 2 + 8;
    const halfHeight = 10;

    return {
        left: centerX - halfWidth,
        right: centerX + halfWidth,
        top: centerY - halfHeight,
        bottom: centerY + halfHeight,
    };
}

function animationProgress(delayMs, durationMs) {
    const elapsed = performance.now() - search.animationStart - delayMs;
    return clamp(elapsed / durationMs, 0, 1);
}

function isRouteAnimationRunning() {
    const totalMs = Math.max(routeDrawMs, dotDelayMs + dotPopMs);
    return performance.now() - search.animationStart < totalMs;
}

function easeOutCubic(t) {
    return 1 - (1 - t) ** 3;
}

function easeOutBack(t) {
    const overshoot = 1.70158;
    return 1 + (overshoot + 1) * (t - 1) ** 3 + overshoot * (t - 1) ** 2;
}

function distanceBetween([ax, ay], [bx, by]) {
    return Math.hypot(bx - ax, by - ay);
}

function overlapsAny(box, boxes) {
    for (const other of boxes) {
        const overlaps = box.left < other.right && box.right > other.left &&
                         box.top < other.bottom && box.bottom > other.top;
        if (overlaps) {
            return true;
        }
    }
    return false;
}

function isOnScreenPx(screenX, screenY, margin) {
    const isInBoundsX = screenX > -margin && screenX < innerWidth + margin;
    const isInBoundsY = screenY > -margin && screenY < innerHeight + margin;

    return isInBoundsX && isInBoundsY;
}

function isOnScreen(polygon) {
    const isInBoundsX = polygon.maxX >= camera.x && polygon.minX <= camera.x + getViewWidth();
    const isInBoundsY = polygon.maxY >= camera.y && polygon.minY <= camera.y + getViewHeight();

    return isInBoundsX && isInBoundsY;
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(value, max));
}

function minZoom() {
    return Math.max(innerWidth / data.meta.width, innerHeight / data.meta.height);
}

function clampTarget() {
    target.zoom = clamp(target.zoom, minZoom(), maxZoom);

    const maxX = data.meta.width - innerWidth / target.zoom;
    const maxY = data.meta.height - innerHeight / target.zoom;
    target.x = clamp(target.x, 0, Math.max(0, maxX));
    target.y = clamp(target.y, 0, Math.max(0, maxY));
}

function startDrag(event) {
    isDragging = true;
    dragDistance = 0;
    velocityX = 0;
    velocityY = 0;
    lastMouseX = event.clientX;
    lastMouseY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
}

function stopDrag(event) {
    isDragging = false;

    if(dragDistance < 5) {
        velocityX = 0;
        velocityY = 0;
        handleMapClick(screenToWorld(event.offsetX, event.offsetY));
        return;
    }

    const timeSinceLastMove = performance.now() - lastMoveTime;

    if(timeSinceLastMove > glideTimeout) {
        velocityX = 0;
        velocityY = 0;
    }
}

function dragMap(event) {
    if (!isDragging) {
        return;
    }

    dragDistance += Math.hypot(event.clientX - lastMouseX, event.clientY - lastMouseY);

    const distanceX = (event.clientX - lastMouseX) / target.zoom;
    const distanceY = (event.clientY - lastMouseY) / target.zoom;

    target.x -= distanceX;
    target.y -= distanceY;
    clampTarget();
    camera.x = target.x;
    camera.y = target.y;

    lastMoveTime = performance.now();
    velocityX = distanceX;
    velocityY = distanceY;

    lastMouseX = event.clientX;
    lastMouseY = event.clientY;
    draw();
}

function zoomMap(event) {
    event.preventDefault();

    zoomAnchor.x = event.offsetX;
    zoomAnchor.y = event.offsetY;

    const worldX = target.x + event.offsetX / target.zoom;
    const worldY = target.y + event.offsetY / target.zoom;

    target.zoom *= Math.exp(-event.deltaY * zoomSpeed);
    target.zoom = clamp(target.zoom, minZoom(), maxZoom);

    target.x = worldX - event.offsetX / target.zoom;
    target.y = worldY - event.offsetY / target.zoom;
    clampTarget();
}

function animate() {
    const zoomDistance = target.zoom - camera.zoom;
    const cameraDeltaX = target.x - camera.x;
    const cameraDeltaY = target.y - camera.y;

    const isZooming = Math.abs(zoomDistance) > 0.0005;
    const isPanning = Math.abs(cameraDeltaX * camera.zoom) > 0.5 || Math.abs(cameraDeltaY * camera.zoom) > 0.5;
    const isGliding = !isDragging && (Math.abs(velocityX) > 0.05 || Math.abs(velocityY) > 0.05);

    if (isGliding) {
        target.x -= velocityX;
        target.y -= velocityY;
        clampTarget();
        camera.x = target.x;
        camera.y = target.y;
        velocityX *= cameraFriction;
        velocityY *= cameraFriction;
        draw();
    }

    if (isZooming) {
        const anchorWorld = screenToWorld(zoomAnchor.x, zoomAnchor.y);
        camera.zoom += zoomDistance * smoothingFactor;
        camera.x = anchorWorld.x - zoomAnchor.x / camera.zoom;
        camera.y = anchorWorld.y - zoomAnchor.y / camera.zoom;
    } else if(isPanning) {
        camera.x += (target.x - camera.x) * smoothingFactor;
        camera.y += (target.y - camera.y) * smoothingFactor;
    }

    if(isZooming || isPanning || isRouteAnimationRunning()) {
        draw();
    }

    requestAnimationFrame(animate);
}

function resize() {
    pixelRatio = window.devicePixelRatio || 1;
    canvas.width = innerWidth * pixelRatio;
    canvas.height = innerHeight * pixelRatio;
    canvas.style.width = innerWidth + 'px';
    canvas.style.height = innerHeight + 'px';

    clampTarget();
    draw();
}

window.addEventListener('resize', resize);

canvas.addEventListener('pointerdown', startDrag);
canvas.addEventListener('pointermove', dragMap);
canvas.addEventListener('pointerup', stopDrag);
canvas.addEventListener('pointercancel', () => { 
    isDragging = false; 
});
canvas.addEventListener('wheel', zoomMap, { passive: false });
window.addEventListener('DOMContentLoaded', init);
