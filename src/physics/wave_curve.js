export class WaveCurve {
    /**
     * @param {number} maxCapacity - Nombre maximal de points alloués
     */
    constructor(maxCapacity) {
        this.maxCapacity = maxCapacity;
        this.activeNumPoints = 0;

        // 8 valeurs par point : x, z, kx, kz, theta, action, radius, amplitude
        this.stride = 8;
        this.data = new Float32Array(this.maxCapacity * this.stride);
    }

    get numPoints() {
        return this.activeNumPoints;
    }

    set numPoints(val) {
        this.activeNumPoints = val;
    }

    setPoint(index, x, z, kx, kz, theta, action, radius, amplitude) {
        if (index >= this.activeNumPoints) return;
        const offset = index * this.stride;
        this.data[offset + 0] = x;
        this.data[offset + 1] = z;
        this.data[offset + 2] = kx;
        this.data[offset + 3] = kz;
        this.data[offset + 4] = theta;
        this.data[offset + 5] = action;
        this.data[offset + 6] = radius;
        this.data[offset + 7] = amplitude;
    }

    getPoint(index) {
        if (index >= this.activeNumPoints) return null;
        const offset = index * this.stride;
        return {
            x:         this.data[offset + 0],
            z:         this.data[offset + 1],
            kx:        this.data[offset + 2],
            kz:        this.data[offset + 3],
            theta:     this.data[offset + 4],
            action:    this.data[offset + 5],
            radius:    this.data[offset + 6],
            amplitude: this.data[offset + 7]
        };
    }

    removePoint(index) {
        if (index < 0 || index >= this.activeNumPoints) return false;

        const offsetToRemove = index * this.stride;
        const endOffset = this.activeNumPoints * this.stride;

        this.data.copyWithin(offsetToRemove, offsetToRemove + this.stride, endOffset);
        this.activeNumPoints--;
        return true;
    }

    clear() {
        this.activeNumPoints = 0;
    }
}