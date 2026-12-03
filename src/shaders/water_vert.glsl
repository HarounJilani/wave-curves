uniform sampler2D uCurveData;
uniform int uNumPoints;
uniform float uTextureWidth; 
uniform float uSc; // seuil de cambrure s_c discuté par le papier et modifiable en temps reel

varying vec3 vWorldNormal;
varying vec3 vWorldPosition;

vec4 readCurvePixel(int pixelIndex) {

    float u = (float(pixelIndex) + 0.5) / uTextureWidth;

    return texture2D(uCurveData, vec2(u, 1.0));
}

// on retourne l'elevation + la normal en une seule passe 
// au lieu de calculer la normal avec 4 appel de différences finies + epsilon...
vec3 calculateElevationAndGradient(vec2 vertPos2D) {
    float rawElevationSum = 0.0;
    vec2 rawGradSum = vec2(0.0);
    float totalSteepness = 0.0; // correspond à 's_t' dans le papier

    for (int i = 0; i < uNumPoints - 1; i++) {
        vec4 pixA1 = readCurvePixel(i * 2);
        vec4 pixA2 = readCurvePixel(i * 2 + 1);
        vec4 pixB1 = readCurvePixel((i + 1) * 2);
        vec4 pixB2 = readCurvePixel((i + 1) * 2 + 1);

        vec2 posA = pixA1.xy;
        vec2 posB = pixB1.xy;
        vec2 ab = posB - posA;
        float abLenSq = dot(ab, ab);

        if (abLenSq > 0.00001 && abLenSq < 1.0) { // on evite les segments très grand
            float s = clamp(dot(vertPos2D - posA, ab) / abLenSq, 0.0, 1.0);
            vec2 projectedPoint = mix(posA, posB, s);
            vec2 diff = vertPos2D - projectedPoint;
            float dist = length(diff);
            
            float radius = mix(pixA2.z, pixB2.z, s);

            if (dist < radius) {
                vec2 k = mix(pixA1.zw, pixB1.zw, s);
                float kNorm = length(k); // ||ki||

                float theta = mix(pixA2.x, pixB2.x, s) + dot(k, diff);
                float amplitude = mix(pixA2.w, pixB2.w, s);
                
                // noyau d'atténuation
                float anglePsi = 3.14159265 * (dist / radius);
                float psi = 0.5 * (1.0 + cos(anglePsi));

                float sinTheta = sin(theta);
                float cosTheta = cos(theta);

                rawElevationSum += (amplitude * psi) * sinTheta;
                totalSteepness += (amplitude * psi) * kNorm;

                // la hauteur local est η_i(x,z) = A * ψ(d) * sin(θ)
                // on calcul le gradient anlytique ∇η = (dη/dx, dη/dz) pour remplacer les 4 appels de différences finies en un appel !
                vec2 gradPsi = vec2(0.0);
                if (dist > 0.00001) 
                {
                    float dPsi_dDist = -0.5 * (3.14159265 / radius) * sin(anglePsi);
                    gradPsi = dPsi_dDist * (diff / dist);
                }
                // le restultat est theoriquement : ∇η_i = A * (∇ψ * sin(θ) + ψ * cos(θ) * k)
                rawGradSum += amplitude * (gradPsi * sinTheta + psi * cosTheta * k);
            }
        }
    }

    // application de l'equation 29 (Soft-clamping)
    if (totalSteepness > 0.0001) 
    {
        float clampFactor = (uSc / totalSteepness) * tanh(totalSteepness / uSc);
        return vec3(rawElevationSum * clampFactor, rawGradSum * clampFactor);
    }

    return vec3(rawElevationSum, rawGradSum);
}

void main() {
    vec3 transformed = position;
    vec2 vertPos2D = position.xz;

    // on calcule simultané la hauteur et du gradient analytique
    vec3 elevAndGrad = calculateElevationAndGradient(vertPos2D);
    transformed.y += elevAndGrad.x;

    // la normale de la surface est donc  F(x,y,z) = y - η(x,z)
    float dHdx = elevAndGrad.y;
    float dHdz = elevAndGrad.z;
    vec3 trueNormal = normalize(vec3(-dHdx, 1.0, -dHdz));

    // on travaille en world space
    vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
    vWorldPosition = worldPosition.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * trueNormal);

    gl_Position = projectionMatrix * viewMatrix * worldPosition;
}