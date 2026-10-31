import { SceneManager } from './scene/scene_manager.js';
import { createWaterMesh } from './scene/water_mesh.js';
import * as THREE from 'three';
import Stats from 'three/addons/libs/stats.module.js';
import { GUI } from 'three/addons/libs/lil-gui.module.min.js'; // Import de l'UI

import { BaseFlow } from './physics/base_flow.js';
import { Simulator } from './physics/simulator.js';
import { WaveCurve } from './physics/wave_curve.js';

const container = document.getElementById('canvas-container') || document.body;
const sceneManager = new SceneManager(container);

// ==========================================
// CONSTANTES ET PARAMÈTRES UI
// ==========================================
const POOL_HALF_SIZE = sceneManager.poolSize * 0.5; // 5.0 mètres
const MAX_GPU_CAPACITY = 2048;
const MAX_ACTIVE_CURVES = 20; 

// Paramètres éditables via l'interface
const uiParams = {
    numPoints: 24,          // Résolution de la courbe
    waveWidth: 3.0,         // Largeur (mètres)
    wavenumber: 1.0,          // ||k|| = 2*PI / lambda (Longueur d'onde ~ 1m)
    initialAction: 2.0,     // Énergie initiale
    radius: 1.5,            // Rayon d'influence
    isPaused: false,       
    clearWaves: () => { activeCurves.length = 0; }
};

const activeCurves = [];
const tempK = new THREE.Vector2();

/**
 * Instancie une onde géométrique uniquement dans les limites de la piscine.
 */
function spawnWave(startX, startZ, baseFlow, simulator, time) {
    if (Math.abs(startX) > POOL_HALF_SIZE || Math.abs(startZ) > POOL_HALF_SIZE) return;

    const lambda_min = baseFlow.getOptimalWaveParameters(startX, startZ, time, tempK);
    if (lambda_min > -0.01) return;

    if (activeCurves.length >= MAX_ACTIVE_CURVES) {
        activeCurves.shift();
    }

    const numPts = uiParams.numPoints;
    const spacing = uiParams.waveWidth / (numPts - 1);

    const curve = new WaveCurve(MAX_GPU_CAPACITY);
    curve.numPoints = numPts;

    const kNorm = uiParams.wavenumber;
    const tx = -tempK.y;
    const tz = tempK.x;

    const kx = tempK.x * kNorm;
    const kz = tempK.y * kNorm;

    // Utilisation du paramètre de l'UI combiné à la force du courant
    const initialAction = Math.abs(lambda_min) * uiParams.initialAction;
    const milieu = (numPts - 1) * 0.5;

    let validPointsCount = 0;
    for (let i = 0; i < numPts; i++) {
        const x = startX + (i - milieu) * spacing * tx;
        const z = startZ + (i - milieu) * spacing * tz;

        if (Math.abs(x) <= POOL_HALF_SIZE && Math.abs(z) <= POOL_HALF_SIZE) {
            curve.setPoint(validPointsCount, x, z, kx, kz, 0.0, initialAction, uiParams.radius, 0.0);
            validPointsCount++;
        }
    }

    curve.numPoints = validPointsCount;
    if (curve.numPoints >= 2) {
        activeCurves.push(curve);
    }
}

function cullOutOfBoundsPoints(curve) {
    const stride = curve.stride;
    const data = curve.data;

    for (let i = curve.numPoints - 1; i >= 0; i--) {
        const offset = i * stride;
        const x = data[offset + 0];
        const z = data[offset + 1];

        if (Math.abs(x) > POOL_HALF_SIZE || Math.abs(z) > POOL_HALF_SIZE) {
            curve.removePoint(i);
        }
    }
}

async function init() {
    const waterMesh = await createWaterMesh();
    sceneManager.add(waterMesh);

    const clock = new THREE.Clock();
    const baseFlow = new BaseFlow();
    const simulator = new Simulator();

    const stats = new Stats();
    stats.showPanel(0);
    stats.dom.style.transform = 'scale(2.25)';
    stats.dom.style.transformOrigin = 'top left';
    document.body.appendChild(stats.dom);

    // ==========================================
    // INITIALISATION DE L'INTERFACE UTILISATEUR
    // ==========================================
    const gui = new GUI({ title: 'Contrôles de simulation' });

    gui.add(baseFlow, 'flowType', {
    'Canal convergent': 'canal',
    'Tourbillon ': 'vortex',
    }).name('Type de courant');

    gui.domElement.style.width = '650px';
    gui.domElement.style.fontSize = '20px';
    gui.add(uiParams, 'initialAction', 0.15, 10.0, 0.05).name('Énergie (action)');
    gui.add(uiParams, 'waveWidth', 1.0, 10.0, 0.5).name('Largeur (mètres)');
    gui.add(uiParams, 'wavenumber', 1.0, 9.0, 0.1).name('Nombre d\'onde ||k||');
    gui.add(uiParams, 'radius', 0.1, 5.0, 0.1).name('Rayon');
    gui.add(uiParams, 'numPoints', 4, 64, 1).name('Résolution de la courbe');
    gui.add(baseFlow, 'speed', 0.0, 3.0, 0.1).name('Vitesse courant');
    gui.add(uiParams, 'isPaused').name('Pause');
    gui.add(uiParams, 'clearWaves').name('Supprimer les vagues');

    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    const waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const intersectPoint = new THREE.Vector3();
    let isPointerInsidePool = false;

    function updatePointerTarget(event) {
        const rect = container.getBoundingClientRect();
        mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        raycaster.setFromCamera(mouse, sceneManager.camera);
        if (raycaster.ray.intersectPlane(waterPlane, intersectPoint)) {
            isPointerInsidePool = (Math.abs(intersectPoint.x) <= POOL_HALF_SIZE && Math.abs(intersectPoint.z) <= POOL_HALF_SIZE);
        } else {
            isPointerInsidePool = false;
        }
    }

    // Création de vague strictement liée au clic (pas de timer périodique)
    container.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return; // Ignore le clic droit / molette
        updatePointerTarget(e);
        
        if (isPointerInsidePool) {
            spawnWave(intersectPoint.x, intersectPoint.z, baseFlow, simulator, simTime);
        }
    });

    container.addEventListener('pointermove', updatePointerTarget);
    container.addEventListener('contextmenu', (e) => e.preventDefault());

    const FIXED_DT = 1.0 / 60.0;
    let accumulator = 0.0;
    let simTime = 0.0;

    function animate() {
        stats.begin();
        requestAnimationFrame(animate);

        const realDt = clock.getDelta();
        const elapsedTime = clock.getElapsedTime();

        accumulator += Math.min(realDt, 0.1);

        while (accumulator >= FIXED_DT) {
            if (!uiParams.isPaused){
                for (let i = activeCurves.length - 1; i >= 0; i--) {
                    const curve = activeCurves[i];
                    simulator.update(FIXED_DT, simTime, baseFlow, curve);
                    cullOutOfBoundsPoints(curve);

                    if (curve.numPoints === 0) {
                        activeCurves.splice(i, 1);
                    }
                }
                simTime += FIXED_DT;
            }
            accumulator -= FIXED_DT;

        }

        const curveData = waterMesh.userData.curveData;
        let globalPointIndex = 0;

        for (let c = 0; c < activeCurves.length; c++) {
            const curve = activeCurves[c];
            const currentNumPoints = curve.numPoints;
            const data = curve.data;
            const stride = curve.stride;

            for (let i = 0; i < currentNumPoints; i++) {
                if (globalPointIndex >= MAX_GPU_CAPACITY) break;

                const srcOffset = i * stride;
                const dstOffset = globalPointIndex * 8;

                curveData[dstOffset + 0] = data[srcOffset + 0];
                curveData[dstOffset + 1] = data[srcOffset + 1];
                curveData[dstOffset + 2] = data[srcOffset + 2];
                curveData[dstOffset + 3] = data[srcOffset + 3];
                curveData[dstOffset + 4] = data[srcOffset + 4];
                curveData[dstOffset + 5] = data[srcOffset + 5];
                curveData[dstOffset + 6] = data[srcOffset + 6];
                curveData[dstOffset + 7] = data[srcOffset + 7];

                globalPointIndex++;
            }
        }

        waterMesh.userData.curveTexture.needsUpdate = true;
        waterMesh.material.uniforms.uNumPoints.value = globalPointIndex;

        const lightWorldDir = new THREE.Vector3(0.5, 0.7, 0.5).normalize();
        const lightViewDir = lightWorldDir.clone().transformDirection(sceneManager.camera.matrixWorldInverse);
        waterMesh.material.uniforms.uLightDirection.value.copy(lightViewDir);
        waterMesh.material.uniforms.uTime.value = elapsedTime;

        // On passe le vrai delta time au SceneManager pour un mouvement caméra régulier
        sceneManager.render(realDt);
        stats.end();
    }

    animate();
}

init();