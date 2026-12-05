const categories = {
    grocery:    { label: 'Grocery',             colour: '#f08a24', weight: 25, fullScoreMinutes: 10 },
    transit:    { label: 'Transit',             colour: '#2f6fe0', weight: 20, fullScoreMinutes: 5 },
    pharmacy:   { label: 'Pharmacy',            colour: '#15a5b5', weight: 15, fullScoreMinutes: 10 },
    healthcare: { label: 'Doctor / clinic',     colour: '#e0334c', weight: 10, fullScoreMinutes: 15 },
    park:       { label: 'Park',                colour: '#3f9f4a', weight: 10, fullScoreMinutes: 5 },
    school:     { label: 'School',              colour: '#d6b21a', weight: 10, fullScoreMinutes: 10 },
    community:  { label: 'Library / community', colour: '#8e5bd6', weight: 10, fullScoreMinutes: 15 },
};

const zeroScoreMinutes = 20;

const walkingSpeed = 1.33; // IN METERS PER SECOND

const weatherModes = {
    Sun:  { speed: 1.0,  stairs: 1.0, description: 'in the sun'},
    Rain: { speed: 0.9,  stairs: 0.8, description: 'in the rain' },
    Snow: { speed: 0.75, stairs: 0.5, description: 'in the snow' },
    Ice: { speed: 0.6, stairs: 0.3, description: 'on icy sidewalks'},
};

let weather = 'Sun';
const idealWeather = 'Sun';

let adjacency = [];

// allows Djistrka to ask if there is a service available
const servicesAtNode = new Map();

const search = {
    startNode: -1,
    results: {},
    score: 0,
    animationStart: 0,
};

function buildGraph() {
    adjacency = Array.from({ length: data.nodes.length }, () => []);

    for (const [a, b, length, flags] of data.edges) {
        adjacency[a].push({ to: b, length, flags });
        adjacency[b].push({ to: a, length, flags });
    }

    for (const service of data.services) {
        for (const node of service.nodes) {
            if (!servicesAtNode.has(node)) {
                servicesAtNode.set(node, []);
            }
            servicesAtNode.get(node).push(service);
        }
    }
}

function walkingSeconds(length, flags, weatherName) {
    const mode = weatherModes[weatherName];
    let speed = walkingSpeed;

    if (!hasFlag(flags, flagIndoors)) {
        speed *= mode.speed;
    }
    if (hasFlag(flags, flagStairs)) {
        speed *= 0.5 * mode.stairs;
    }

    return length / speed;
}

class MinHeap {
    constructor() {
        this.items = [];
    }

    get size() {
        return this.items.length;
    }

    push(node, time) {
        const items = this.items;
        items.push({ node, time });

        let i = items.length - 1;
        while (i > 0) {
            const parent = Math.floor((i - 1) / 2);
            if (items[parent].time <= items[i].time) {
                break;
            }
            [items[parent], items[i]] = [items[i], items[parent]];
            i = parent;
        }
    }

    pop() {
        const items = this.items;
        const top = items[0];
        const last = items.pop();

        if (items.length > 0) {
            items[0] = last;

            let i = 0;
            while (true) {
                const left = 2 * i + 1;
                const right = left + 1;
                let smallest = i;

                if (left < items.length && items[left].time < items[smallest].time) {
                    smallest = left;
                }
                if (right < items.length && items[right].time < items[smallest].time) {
                    smallest = right;
                }
                if (smallest === i) {
                    break;
                }

                [items[smallest], items[i]] = [items[i], items[smallest]];
                i = smallest;
            }
        }

        return top;
    }
}

function findNearestServices(startNode, weatherName) {
    const nodeCount = data.nodes.length;
    const bestTime = new Float64Array(nodeCount).fill(Infinity);
    const previous = new Int32Array(nodeCount).fill(-1);
    const finished = new Uint8Array(nodeCount);

    const results = {};
    let categoriesLeft = Object.keys(categories).length;
    const maxSeconds = zeroScoreMinutes * 60;

    const queue = new MinHeap();
    bestTime[startNode] = 0;
    queue.push(startNode, 0);

    while (queue.size > 0 && categoriesLeft > 0) {
        const { node, time } = queue.pop();

        if (finished[node]) {
            continue;
        }
        if (time > maxSeconds) {
            break;
        }
        finished[node] = 1;

        for (const service of servicesAtNode.get(node) ?? []) {
            if (!results[service.cat]) {
                results[service.cat] = { service, node, seconds: time };
                categoriesLeft--;
            }
        }

        for (const edge of adjacency[node]) {
            const newTime = time + walkingSeconds(edge.length, edge.flags, weatherName);

            if (newTime < bestTime[edge.to]) {
                bestTime[edge.to] = newTime;
                previous[edge.to] = node;
                queue.push(edge.to, newTime);
            }
        }
    }

    for (const result of Object.values(results)) {
        result.path = buildPath(previous, result.node);
    }

    return results;
}

function buildPath(previous, target) {
    const path = [];
    for (let node = target; node !== -1; node = previous[node]) {
        path.push(node);
    }
    return path.reverse();
}

function nearestNode(worldX, worldY) {
    let best = -1;
    let bestDistance = Infinity;

    data.nodes.forEach(([x, y], i) => {
        const distance = (x - worldX) ** 2 + (y - worldY) ** 2;
        if (distance < bestDistance) {
            bestDistance = distance;
            best = i;
        }
    });

    return best;
}

// SCORING

function categoryScore(seconds, fullScoreMinutes) {
    const minutes = seconds / 60;

    if (minutes <= fullScoreMinutes) {
        return 1;
    }
    if (minutes >= zeroScoreMinutes) {
        return 0;
    }
    return 1 - (minutes - fullScoreMinutes) / (zeroScoreMinutes - fullScoreMinutes);
}

function totalScore(results) {
    let score = 0;

    for (const [key, category] of Object.entries(categories)) {
        const result = results[key];
        if (result) {
            score += category.weight * categoryScore(result.seconds, category.fullScoreMinutes);
        }
    }

    return Math.round(score);
}

function runSearch(startNode) {
    search.startNode = startNode;
    search.results = findNearestServices(startNode, weather);
    search.score = scoreInIdealWeather(startNode);
    search.animationStart = performance.now();
}

function scoreInIdealWeather(startNode) {
    let idealResults;

    if (weather === idealWeather) {
        idealResults = search.results;
    } else {
        idealResults = findNearestServices(startNode, idealWeather);
    }

    return totalScore(idealResults);
}