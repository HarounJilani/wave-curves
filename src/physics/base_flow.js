import * as THREE from 'three';

export class BaseFlow {
    constructor(speed = 1.0) {
        this.speed = speed;
        this.flowType = 'canal';

        this._velResult = new THREE.Vector2();
        
        this._vPlusX = new THREE.Vector2();
        this._vMinusX = new THREE.Vector2();
        this._vPlusZ = new THREE.Vector2();
        this._vMinusZ = new THREE.Vector2();

        this._gradResult = { Uxx: 0.0, Uxz: 0.0, Uzx: 0.0, Uzz: 0.0 };
        this._matDResult = { Dxx: 0.0, Dzz: 0.0, Dxz: 0.0 };
    }

    /**
     * on évalue le champ de vitesse U(x, z)
     * @param {number} x - coordonnée spatiale X
     * @param {number} z - coordonnée spatiale Z
     * @param {THREE.Vector2} out 
     * @returns {THREE.Vector2} - vecteur vitesse (Ux, Uz)
     */
    getVelocity(x, z, time, out = this._velResult) // on pourrait utiliser le temps
    {
        if (this.flowType === 'canal') 
        {
            const Ux = -0.15 * x;
            const Uz = this.speed * (0.6 + 0.35 * Math.exp(-0.15 * x * x));
            out.set(Ux, Uz);
        } 
        else if (this.flowType === 'vortex') 
        {
            const r2 = x * x + z * z + 1.5;
            const swirl = 1.5 * this.speed;
            const Ux = (-z * swirl) / r2 - 0.12 * x;
            const Uz = ( x * swirl) / r2 - 0.12 * z;
            out.set(Ux, Uz);
        } 

        else if (this.flowType === 'jet') 
        {
            const width = 2.0;
            const Uz = 1.5 * this.speed * Math.exp(-(x * x) / (width * width));
            out.set(0.0, Uz);
        }
        return out;
    }

     // on evalue le gradient de vitesse par différences finies
    getVelocityGradient(x, z, time, out = this._gradResult) 
    {
        const epsilon = 0.01; 

        this.getVelocity(x + epsilon, z, time, this._vPlusX);
        this.getVelocity(x - epsilon, z, time, this._vMinusX);
        this.getVelocity(x, z + epsilon, time, this._vPlusZ);
        this.getVelocity(x, z - epsilon, time, this._vMinusZ);

        out.Uxx = (this._vPlusX.x - this._vMinusX.x) / (2 * epsilon);
        out.Uxz = (this._vPlusZ.x - this._vMinusZ.x) / (2 * epsilon);
        out.Uzx = (this._vPlusX.y - this._vMinusX.y) / (2 * epsilon);
        out.Uzz = (this._vPlusZ.y - this._vMinusZ.y) / (2 * epsilon);

        return out;
    }

    getMatrixD(x, z, time, out = this._matDResult) 
    {
        this.getVelocityGradient(x, z, time, this._gradResult);

        out.Dxx = this._gradResult.Uxx;
        out.Dzz = this._gradResult.Uzz;
        out.Dxz = 0.5 * (this._gradResult.Uxz + this._gradResult.Uzx);
        
        return out;
    }
     // on isole l'axe de compression maximale du fluide le vecteur d'onde k
    getOptimalWaveParameters(x, z, time, outK) 
    {
        const matD = this.getMatrixD(x, z, time, this._matDResult);

        const a = matD.Dxx;
        const b = matD.Dxz; 
        const c = matD.Dzz;

        const trace = a + c;
        const diff = a - c; // idendité remarquable
        const discriminant = Math.sqrt(diff * diff + 4.0 * b * b);  // > 0

        const lambda_min = 0.5 * (trace - discriminant); // forcement la plus petite car  -discriminant et pas +

        if (Math.abs(b) < 1e-6) 
        {
            if (a < c) {
                outK.set(1.0, 0.0);
            } else {
                outK.set(0.0, 1.0);
            }
        } 
        else 
        {
            const vx = -b;
            const vz = a - lambda_min;

            const norm = Math.sqrt(vx * vx + vz * vz);
            if (norm > 1e-6) {
                outK.set(vx / norm, vz / norm);
            } else {
                outK.set(1.0, 0.0); 
            }
        }
        return lambda_min;
    }
}