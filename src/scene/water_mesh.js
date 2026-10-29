import * as THREE from 'three';

export async function createWaterMesh() {
    const [vertexShader, fragmentShader] = await Promise.all([
        fetch('./src/shaders/water_vert.glsl').then(res => res.text()),
        fetch('./src/shaders/water_frag.glsl').then(res => res.text())
    ]);

    const geometry = new THREE.PlaneGeometry(10, 10, 256, 256);
    geometry.rotateX(-Math.PI / 2); // XZ horizontal

    // 1. Initialisation de la texture de données pour les Wave Curves
    // On fixe une capacité maximale (ex: 50 points de contrôle pour le test)
    const maxPoints = 2048;
    const curveData = new Float32Array(maxPoints * 2 * 4); // 2 pixels par point, 4 canaux RGBA
    const curveTexture = new THREE.DataTexture(
        curveData,
        maxPoints * 2,
        1,
        THREE.RGBAFormat,
        THREE.FloatType
    );
    curveTexture.needsUpdate = true;

    const material = new THREE.ShaderMaterial({
        vertexShader: vertexShader,
        fragmentShader: fragmentShader,
        wireframe: false,
        side: THREE.DoubleSide,
        uniforms: {
            uTime: { value: 0 },
            uLightDirection: { value: new THREE.Vector3(0.5, 0.5, 1.0).normalize() },
            uWaterColor: { value: new THREE.Color(0x0a3d5c) },
            uSkyColor: { value: new THREE.Color(0x8ecae6) },
            // Ajout des uniforms requis pour le rendu des Wave Curves
            uCurveData: { value: curveTexture },
            uNumPoints: { value: 0 },
            uTextureWidth: { value: maxPoints * 2.0 }
        }
    });

    const mesh = new THREE.Mesh(geometry, material);

    // 2. On expose les références utiles dans userData pour y accéder depuis main.js
    mesh.userData = {
        curveData: curveData,
        curveTexture: curveTexture,
        maxPoints: maxPoints
    };

    return mesh;
}
