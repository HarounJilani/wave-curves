import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export class SceneManager {
    constructor(canvasContainer) {
        this.poolSize = 10.0;

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0xb8d4e8);
        this.scene.fog = new THREE.Fog(0xb8d4e8, 18, 42);

        this.camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 100);
        this.camera.position.set(9, 7.5, 11);
        this.camera.lookAt(0, 0, 0);

        this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.0;
        canvasContainer.appendChild(this.renderer.domElement);

        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.target.set(0, -0.25, 0);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.06;
        this.controls.maxPolarAngle = Math.PI * 0.49;
        
        // Désactive le zoom natif saccadé pour utiliser notre zoom smooth
        this.controls.enableZoom = false; 
        this.minDistance = 2.0;
        this.maxDistance = 30.0;
        
        // Sépare les clics : Gauche (libre pour les vagues), Molette (Pan), Droit (Rotation)
        this.controls.mouseButtons = {
            LEFT: null,
            MIDDLE: THREE.MOUSE.PAN,
            RIGHT: THREE.MOUSE.ROTATE
        };
        this.controls.update();

        this.targetZoomDistance = this.camera.position.distanceTo(this.controls.target);

        // Vecteurs pré-alloués pour le mouvement fluide (Zero-GC)
        this._zoomDir = new THREE.Vector3();
        this._forward = new THREE.Vector3();
        this._right = new THREE.Vector3();
        this._moveDelta = new THREE.Vector3();
        this._keys = { forward: false, backward: false, left: false, right: false, up: false, down: false };

        this._initSmoothCameraEvents();

        this.scene.add(new THREE.HemisphereLight(0xe5f5ff, 0x536575, 1.7));
        const sun = new THREE.DirectionalLight(0xfff3d8, 2.4);
        sun.position.set(-5, 10, 6);
        this.scene.add(sun);
        const fill = new THREE.DirectionalLight(0x91cfff, 0.8);
        fill.position.set(7, 4, -5);
        this.scene.add(fill);

        this.createPool();
        window.addEventListener('resize', () => this.onWindowResize(), false);
    }

    _initSmoothCameraEvents() {
        const dom = this.renderer.domElement;

        // Zoom à la molette (Interpolation douce)
        dom.addEventListener('wheel', (e) => {
            e.preventDefault();
            const delta = Math.sign(e.deltaY);
            this.targetZoomDistance *= (1.0 + delta * 0.1); // +/- 10% par cran
            this.targetZoomDistance = Math.max(this.minDistance, Math.min(this.maxDistance, this.targetZoomDistance));
        }, { passive: false });

        // Mouvement ZQSD + E/F
        window.addEventListener('keydown', (e) => {
            if (e.target.tagName === 'INPUT') return;
            switch (e.code) {
                case 'KeyW': case 'ArrowUp':    this._keys.forward = true; break;
                case 'KeyS': case 'ArrowDown':  this._keys.backward = true; break;
                case 'KeyA': case 'ArrowLeft':  this._keys.left = true; break;
                case 'KeyD': case 'ArrowRight': this._keys.right = true; break;
                case 'KeyE': this._keys.up = true; break;
                case 'KeyF': this._keys.down = true; break;
            }
        });

        window.addEventListener('keyup', (e) => {
            switch (e.code) {
                case 'KeyW': case 'ArrowUp':    this._keys.forward = false; break;
                case 'KeyS': case 'ArrowDown':  this._keys.backward = false; break;
                case 'KeyA': case 'ArrowLeft':  this._keys.left = false; break;
                case 'KeyD': case 'ArrowRight': this._keys.right = false; break;
                case 'KeyE': this._keys.up = false; break;
                case 'KeyF': this._keys.down = false; break;
            }
        });
    }

    createPool() {
        const poolGroup = new THREE.Group();
        const poolSize = this.poolSize;
        const floorY = -1.35;
        const wallHeight = 1.65;
        const wallThickness = 0.35;

        const tileCanvas = document.createElement('canvas');
        tileCanvas.width = 512;
        tileCanvas.height = 512;
        const ctx = tileCanvas.getContext('2d');
        ctx.fillStyle = '#b7dce6';
        ctx.fillRect(0, 0, 512, 512);
        const tile = 64;
        for (let y = 0; y < 512; y += tile) {
            for (let x = 0; x < 512; x += tile) {
                ctx.fillStyle = ((x / tile + y / tile) % 2 === 0) ? '#cce8ed' : '#a8d1dc';
                ctx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
            }
        }
        ctx.strokeStyle = 'rgba(36, 92, 113, 0.45)';
        ctx.lineWidth = 3;
        for (let p = 0; p <= 512; p += tile) {
            ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 512); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(512, p); ctx.stroke();
        }
        const tileTexture = new THREE.CanvasTexture(tileCanvas);
        tileTexture.colorSpace = THREE.SRGBColorSpace;
        tileTexture.wrapS = tileTexture.wrapT = THREE.RepeatWrapping;
        tileTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

        const floor = new THREE.Mesh(
            new THREE.PlaneGeometry(poolSize, poolSize),
            new THREE.MeshStandardMaterial({ map: tileTexture, roughness: 0.32, metalness: 0.02, side: THREE.DoubleSide })
        );
        floor.rotation.x = -Math.PI / 2;
        floor.position.y = floorY;
        poolGroup.add(floor);

        const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x8cbecb, roughness: 0.55, metalness: 0.02 });
        const outerMaterial = new THREE.MeshStandardMaterial({ color: 0xd6dfe2, roughness: 0.78 });
        const half = poolSize / 2;
        const walls = [
            { x: 0, z: -half, sx: poolSize + wallThickness, sz: wallThickness },
            { x: 0, z: half, sx: poolSize + wallThickness, sz: wallThickness },
            { x: -half, z: 0, sx: wallThickness, sz: poolSize },
            { x: half, z: 0, sx: wallThickness, sz: poolSize }
        ];
        for (const wall of walls) {
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(wall.sx, wallHeight, wall.sz), wallMaterial);
            mesh.position.set(wall.x, floorY + wallHeight / 2, wall.z);
            poolGroup.add(mesh);
        }

        const rimParts = [
            [poolSize + 0.8, 0.22, 0.32, 0, 0.12, -half - 0.16],
            [poolSize + 0.8, 0.22, 0.32, 0, 0.12, half + 0.16],
            [0.32, 0.22, poolSize, -half - 0.16, 0.12, 0],
            [0.32, 0.22, poolSize, half + 0.16, 0.12, 0]
        ];
        for (const [sx, sy, sz, x, y, z] of rimParts) {
            const part = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), outerMaterial);
            part.position.set(x, y, z);
            poolGroup.add(part);
        }

        this.scene.add(poolGroup);
        this.pool = poolGroup;
    }

    add(object) { this.scene.add(object); }

    onWindowResize() {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    }

    render(dt = 0.016) {
        // Déplacement fluide (ZQSD + E/F)
        if (this._keys.forward || this._keys.backward || this._keys.left || this._keys.right || this._keys.up || this._keys.down) {
            this.camera.getWorldDirection(this._forward);
            this._forward.y = 0.0;
            this._forward.normalize();
            this._right.crossVectors(this._forward, this.camera.up).normalize();

            const moveSpeed  = 3.25 * dt;
            this._moveDelta.set(0, 0, 0);
            
            if (this._keys.forward)  this._moveDelta.addScaledVector(this._forward, moveSpeed);
            if (this._keys.backward) this._moveDelta.addScaledVector(this._forward, -moveSpeed);
            if (this._keys.right)    this._moveDelta.addScaledVector(this._right, moveSpeed);
            if (this._keys.left)     this._moveDelta.addScaledVector(this._right, -moveSpeed);
            if (this._keys.up)       this._moveDelta.y += moveSpeed;
            if (this._keys.down)     this._moveDelta.y -= moveSpeed;

            this.camera.position.add(this._moveDelta);
            this.controls.target.add(this._moveDelta);
        }

        this.controls.update();

        // Zoom interpolé
        this._zoomDir.subVectors(this.camera.position, this.controls.target);
        const currentDist = this._zoomDir.length();
        if (Math.abs(currentDist - this.targetZoomDistance) > 1e-4) {
            const smoothDist = THREE.MathUtils.lerp(currentDist, this.targetZoomDistance, 0.1);
            this._zoomDir.normalize().multiplyScalar(smoothDist);
            this.camera.position.copy(this.controls.target).add(this._zoomDir);
        }

        this.renderer.render(this.scene, this.camera);
    }
}