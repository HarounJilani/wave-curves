import * as THREE from 'three';

export async function createWaterMesh(tileTexture, maxPoints = 2048) {
    const [vertexShader, fragmentShader] = await Promise.all([
        fetch('./src/shaders/water_vert.glsl').then(res => res.text()),
        fetch('./src/shaders/water_frag.glsl').then(res => res.text())
    ]);

    const geometry = new THREE.PlaneGeometry(10, 10, 256, 256);
    geometry.rotateX(-Math.PI / 2); 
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
            uLightDirection: { value: new THREE.Vector3(0.5, 0.7, 0.5).normalize() },
            uSkyColor:       { value: new THREE.Color(0xb8d4e8) }, 
            uFloorTexture:   { value: tileTexture },
            uPoolMin:        { value: new THREE.Vector3(-4.825, -1.35, -4.825) },
            uPoolMax:        { value: new THREE.Vector3( 4.825,  0.0,   4.825) },
            uCurveData:      { value: curveTexture },
            uNumPoints:      { value: 0 },
            uTextureWidth:   { value: maxPoints * 2.0 },
            uSc: { value: 0.5 }
        }
    });

    const mesh = new THREE.Mesh(geometry, material);

    mesh.userData = {
        curveData: curveData,
        curveTexture: curveTexture,
        maxPoints: maxPoints
    };

    return mesh;
}
