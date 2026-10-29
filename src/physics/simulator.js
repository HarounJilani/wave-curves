import * as THREE from 'three';
import { BaseFlow } from './base_flow.js';

export class Simulator {
    constructor() {
        // Paramètres physiques globaux
        this.g = 9.81;              // Gravité (m/s^2)
        this.gamma = 0.0728;        // Tension superficielle de l'eau (N/m)
        this.rho = 1000.0;          // Densité de l'eau (kg/m^3)
        this.nu = 1e-6; // viscosité

        // Bornes de sécurité pour le rayon (évite les instabilités numériques)
        this.minRadius = 0.05;
        this.maxRadius = 5.0;
    }


    update(dt, time, baseFlow, waveCurve) {

        // Attention : la boucle ci-dessous DOIT évaluer dynamiquement le nombre de points
        // car il change selon les déformations !
        let numPoints = waveCurve.numPoints;


        const oldPositions = new Array(numPoints);
        const oldAreas = new Float32Array(numPoints);
        const normals = new Array(numPoints);
        const omegaAtPoint = new Float32Array(numPoints);
        const kNormAtPoint = new Float32Array(numPoints);


        // ==========================================
        // PHASE 1 : Capture géométrique (Instant t)
        // ==========================================
        for (let i = 0; i < numPoints; i++) {
            const p = waveCurve.getPoint(i);
            oldPositions[i] = new THREE.Vector2(p.x, p.z);

            // Gestion des limites pour les voisins
            const prevIdx = Math.max(0, i - 1);
            const nextIdx = Math.min(numPoints - 1, i + 1);

            const prev = waveCurve.getPoint(prevIdx);
            const next = waveCurve.getPoint(nextIdx);

            // Calcul du vecteur tangent T
            let tx = next.x - prev.x;
            let tz = next.z - prev.z;

            // Si le point est isolé ou les voisins superposés, utiliser un axe par défaut
            const tLen = Math.sqrt(tx * tx + tz * tz);
            if (tLen > 1e-6) {
                tx /= tLen;
                tz /= tLen;
            } else {
                tx = 1.0;
                tz = 0.0;
            }

            // La normale unitaire n est la rotation de 90° de la tangente (-tz, tx)
            normals[i] = new THREE.Vector2(-tz, tx);

            // Calcul de la demi-distance locale L_i
            const distPrev = Math.sqrt((p.x - prev.x)**2 + (p.z - prev.z)**2);
            const distNext = Math.sqrt((next.x - p.x)**2 + (next.z - p.z)**2);

            // Facteur correctif pour les extrémités (elles n'ont qu'un seul voisin réel)
            let L_i = (distPrev + distNext) * 0.5;
            if (i === 0) L_i = distNext;
            if (i === numPoints - 1) L_i = distPrev;

            // Aire géométrique initiale (a^n = L_i * 2r)
            oldAreas[i] = L_i * (2.0 * p.radius);
        }

        // ==========================================
        // PHASE 2 : Intégration d'Euler (Instant t + dt)
        // ==========================================
        for (let i = 0; i < numPoints; i++) {
            const p = waveCurve.getPoint(i);
            const n_i = normals[i];

            // 1. Requêtes au BaseFlow
            const U = baseFlow.getVelocity(p.x, p.z, time);
            const gradU = baseFlow.getVelocityGradient(p.x, p.z, time);

            // 2. Cinématique de l'onde (Dispersion)
            const kNorm = Math.sqrt(p.kx * p.kx + p.kz * p.kz);
            let omega = 0;
            let cg_x = 0, cg_z = 0;

            if (kNorm > 1e-6) {
                // Équation 14 : Pulsation avec tension superficielle
                const k_term = this.g + (this.gamma / this.rho) * (kNorm * kNorm);
                omega = Math.sqrt(k_term * kNorm);


                // Dérivée analytique d(omega)/dk pour la vitesse de groupe Cg
                const cgNorm = (this.g + 3.0 * (this.gamma / this.rho) * (kNorm * kNorm)) / (2.0 * omega);

                // Vecteur vitesse de groupe (dirigé par k)
                cg_x = (p.kx / kNorm) * cgNorm;
                cg_z = (p.kz / kNorm) * cgNorm;
            }
            omegaAtPoint[i] = omega;
            kNormAtPoint[i] = kNorm;

            // 3. Intégration Équation 15 : Position
            const newX = p.x + (U.x + cg_x) * dt;
            const newZ = p.z + (U.y + cg_z) * dt;

            // 4. Intégration Équation 16 : Vecteur d'onde (Réfraction)
            // dk/dt = -(∇U)^T * k
            const dkx = -(gradU.Uxx * p.kx + gradU.Uzx * p.kz);
            const dkz = -(gradU.Uxz * p.kx + gradU.Uzz * p.kz);
            const newKx = p.kx + dkx * dt;
            const newKz = p.kz + dkz * dt;

            // 5. Intégration Équation 17 : Phase
            const dotKCg = p.kx * cg_x + p.kz * cg_z;
            const newTheta = p.theta + (-omega  + dotKCg) * dt;

            // 6. Intégration Équation 24 : Déformation transversale (Rayon)
            // Taux de déformation scalaire : S = n^T * ∇U * n
            const strain = (gradU.Uxx * n_i.x * n_i.x) +
                           ((gradU.Uxz + gradU.Uzx) * n_i.x * n_i.y) +
                           (gradU.Uzz * n_i.y * n_i.y);

            let newRadius = p.radius + (p.radius * strain) * dt;
            newRadius = Math.max(this.minRadius, Math.min(newRadius, this.maxRadius));

            // Écriture de l'état n+1 (ATTENTION : l'Action reste p.action)
            waveCurve.setPoint(i, newX, newZ, newKx, newKz, newTheta, p.action, newRadius, 0.0);
        }

        // ==========================================
        // PHASE 3 : Loi de conservation de l'Action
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

            // Équation 25 : Nouvelle aire géométrique
            const newArea = new_L_i * (2.0 * p.radius);

            // Évaluation du ratio de conservation
            let newAction = p.action;
            if (newArea > 1e-6 && oldAreas[i] > 1e-6) {
                newAction = p.action * (oldAreas[i] / newArea);
            }


            const amplitude = Math.sqrt(Math.max(newAction * 2.0 * kNormAtPoint[i] / (omegaAtPoint[i] * this.rho), 0));

            waveCurve.setPoint(i, p.x, p.z, p.kx, p.kz, p.theta, newAction, p.radius, amplitude);
      }


        // ==========================================
        // PHASE 4 : Cycle de vie (Friction et Culling)
        // ==========================================

      for (let i = waveCurve.numPoints - 1; i >= 0; i--)
      {
            const p = waveCurve.getPoint(i);
            const kNorm = kNormAtPoint[i];

            // Dissipation visqueuse de l'Action (Friction de l'eau)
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
