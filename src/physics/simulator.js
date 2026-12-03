import * as THREE from 'three';

export class Simulator {
    constructor() {
        this.g = 9.81;              // gravité
        this.gamma = 0.0728;        // tension superficielle de l'eau
        this.rho = 1000.0;          // densité de l'eau (kg/m^3)
        this.nu = 1e-6; // viscosité

        this.minRadius = 0.1;
        this.maxRadius = 5.0;
        this.maxKObserved = 0.0;
        this.frameCounter = 0;
    }


    update(dt, time, baseFlow, waveCurve) {

        let numPoints = waveCurve.numPoints;


        const oldPositions = new Array(numPoints);
        const oldAreas = new Float32Array(numPoints);
        const normals = new Array(numPoints);
        const omegaAtPoint = new Float32Array(numPoints);
        const kNormAtPoint = new Float32Array(numPoints);


        // ==========================================
        // PHASE 1 : Capture géométrique (instant t)
        // ==========================================
        for (let i = 0; i < numPoints; i++) {
            const p = waveCurve.getPoint(i);
            oldPositions[i] = new THREE.Vector2(p.x, p.z);

            const prevIdx = Math.max(0, i - 1);
            const nextIdx = Math.min(numPoints - 1, i + 1);

            const prev = waveCurve.getPoint(prevIdx);
            const next = waveCurve.getPoint(nextIdx);

            // caalcul du vecteur tangent T
            let tx = next.x - prev.x;
            let tz = next.z - prev.z;

            const tLen = Math.sqrt(tx * tx + tz * tz);
            if (tLen > 1e-6) {
                tx /= tLen;
                tz /= tLen;
            } else {
                tx = 1.0;
                tz = 0.0;
            }

            // la normale unitaire n est simplement la rotation de 90° de la tangente (-tz, tx)
            normals[i] = new THREE.Vector2(-tz, tx);

            const distPrev = Math.sqrt((p.x - prev.x)**2 + (p.z - prev.z)**2);
            const distNext = Math.sqrt((next.x - p.x)**2 + (next.z - p.z)**2);

            // elles n'ont qu'un seul voisin réel
            let L_i = (distPrev + distNext) * 0.5;
            if (i === 0) L_i = distNext;
            if (i === numPoints - 1) L_i = distPrev;

            // aire géométrique initiale (a^n = L_i * 2r)
            oldAreas[i] = L_i * (2.0 * p.radius);
        }

        // ==========================================
        // PHASE 2 : intégration d'euler (instant t + dt)
        // ==========================================
        for (let i = 0; i < numPoints; i++) {
            const p = waveCurve.getPoint(i);
            const n_i = normals[i];

            const U = baseFlow.getVelocity(p.x, p.z, time);
            const gradU = baseFlow.getVelocityGradient(p.x, p.z, time);

            // la dispersion 
            const kNorm = Math.sqrt(p.kx * p.kx + p.kz * p.kz);
            let omega = 0;
            let cg_x = 0, cg_z = 0;

            if (kNorm > 1e-6) {
                // équation 14 : la pulsation avec tension superficielle
                const k_term = this.g + (this.gamma / this.rho) * (kNorm * kNorm);
                omega = Math.sqrt(k_term * kNorm);

                // la dérivée analytique d(omega)/dk pour la vitesse de groupe Cg
                const cgNorm = (this.g + 3.0 * (this.gamma / this.rho) * (kNorm * kNorm)) / (2.0 * omega);

                // le veecteur vitesse de groupe (dirigé par k)
                cg_x = (p.kx / kNorm) * cgNorm;
                cg_z = (p.kz / kNorm) * cgNorm;
            }
            omegaAtPoint[i] = omega;
            kNormAtPoint[i] = kNorm;

            // 3 : l'intégration d'équation 15 : position
            const newX = p.x + (U.x + cg_x) * dt;
            const newZ = p.z + (U.y + cg_z) * dt;

            // 4 : intégration équation 16 : vecteur d'onde (réfraction)
            // dk/dt = -(gradient U)^T * k et gravité effective étant nul !
            const dkx = -(gradU.Uxx * p.kx + gradU.Uzx * p.kz);
            const dkz = -(gradU.Uxz * p.kx + gradU.Uzz * p.kz);
            let newKx = p.kx + dkx * dt;
            let newKz = p.kz + dkz * dt;


            // on plafonne le ||k|| pour éviter l'aliasing et les artifcats avec les tourbillons qui augmentent 
            // fortement le ||k||
             const kMax = 13.4;
            const newKNorm = Math.hypot(newKx, newKz);
            if (newKNorm > kMax) {
                const scale = kMax / newKNorm;
                newKx *= scale;
                newKz *= scale;
            }
            

            // 5 : l'intégration de l'équation 17 : phase
            const dotKCg = p.kx * cg_x + p.kz * cg_z;
            const newTheta = p.theta + (-omega  + dotKCg) * dt;

            // 6 : intégration equation 24 : deformation transversale (le rayon)
            const strain = (gradU.Uxx * n_i.x * n_i.x) +
                           ((gradU.Uxz + gradU.Uzx) * n_i.x * n_i.y) +
                           (gradU.Uzz * n_i.y * n_i.y);

            let newRadius = p.radius + (p.radius * strain) * dt;
            newRadius = Math.max(this.minRadius, Math.min(newRadius, this.maxRadius));

            // on écrit maintenant l'état n+1, amplitude à 0 car déterminé dans la phase 3
            waveCurve.setPoint(i, newX, newZ, newKx, newKz, newTheta, p.action, newRadius, 0.0);
        }

        // ==========================================
        // PHASE 3 : loi de conservation de l'action
        // ==========================================
        for (let i = 0; i < numPoints; i++) {
            const p = waveCurve.getPoint(i); // p contient maintenant les positions et rayons n+1

            const prevIdx = Math.max(0, i - 1);
            const nextIdx = Math.min(numPoints - 1, i + 1);

            const prev = waveCurve.getPoint(prevIdx);
            const next = waveCurve.getPoint(nextIdx);

            const distPrev = Math.sqrt((p.x - prev.x)**2 + (p.z - prev.z)**2);
            const distNext = Math.sqrt((next.x - p.x)**2 + (next.z - p.z)**2);

            let new_L_i = (distPrev + distNext) * 0.5;
            if (i === 0) new_L_i = distNext;
            if (i === numPoints - 1) new_L_i = distPrev;

        
            const newArea = new_L_i * (2.0 * p.radius);

            let newAction = p.action;
            if (newArea > 1e-6 && oldAreas[i] > 1e-6) {
                // équation 25 : on determine l'action à n + 1
                newAction = p.action * (oldAreas[i] / newArea);
            }

            // on en déduit l'amplitude : équation 10
            const amplitude = Math.sqrt(Math.max(newAction * 2.0 * kNormAtPoint[i] / (omegaAtPoint[i] * this.rho), 0));
            waveCurve.setPoint(i, p.x, p.z, p.kx, p.kz, p.theta, newAction, p.radius, amplitude);
      }


        // ==========================================
        // PHASE 4 : friction et culling
        // ==========================================
      for (let i = waveCurve.numPoints - 1; i >= 0; i--)
      {
            const p = waveCurve.getPoint(i);
            const kNorm = kNormAtPoint[i];
            
            // on calcule la l'amortissement visqueux de l'action (friction de l'eau)
            const friction = Math.exp(-2.0 * this.nu * kNorm * kNorm * dt);
            const finalAction = p.action * friction;

            const omega = omegaAtPoint[i];
            const finalAmplitude = Math.sqrt(Math.max(finalAction * 2.0 * kNorm / (omega * this.rho), 0));

            const steepness = (finalAmplitude * kNorm) / (2.0 * Math.PI);
            
            if (steepness < 0.001)
            {
                waveCurve.removePoint(i);
            }
            else
            {
              waveCurve.setPoint(i, p.x, p.z, p.kx, p.kz, p.theta, finalAction, p.radius, finalAmplitude);
            }
      }

    }
}
