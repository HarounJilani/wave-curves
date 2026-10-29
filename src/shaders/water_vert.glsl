uniform sampler2D uCurveData;
uniform int uNumPoints;
uniform float uTextureWidth; // CORRECTION 1 : Déclaration explicite de la largeur

// Variables partagées avec le Fragment Shader
varying vec3 vNormal;
varying vec3 vViewPosition;

vec4 readCurvePixel(int pixelIndex) {
    // Normalisation de l'indice du pixel vers l'espace UV [0.0, 1.0]
    // L'ajout de 0.5 cible le centre exact du texel pour éviter l'interpolation matérielle
    float u = (float(pixelIndex) + 0.5) / uTextureWidth;

    // Échantillonnage sur la ligne centrale verticale (y = 0.5)
    return texture2D(uCurveData, vec2(u, 1.0));
}

float calculateElevation(vec2 vertPos2D) {
    float rawElevationSum = 0.0;
    float totalSteepness = 0.0; // Correspond à 's_t' dans le papier

    for (int i = 0; i < uNumPoints - 1; i++) {
        vec4 pixA1 = readCurvePixel(i * 2);
        vec4 pixA2 = readCurvePixel(i * 2 + 1);
        vec4 pixB1 = readCurvePixel((i + 1) * 2);
        vec4 pixB2 = readCurvePixel((i + 1) * 2 + 1);

        vec2 posA = pixA1.xy;
        vec2 posB = pixB1.xy;
        vec2 ab = posB - posA;
        float abLenSq = dot(ab, ab);

        if (abLenSq > 0.00001) {
            float s = clamp(dot(vertPos2D - posA, ab) / abLenSq, 0.0, 1.0);
            vec2 projectedPoint = mix(posA, posB, s);
            float dist = distance(vertPos2D, projectedPoint);
            float radius = mix(pixA2.z, pixB2.z, s);

            if (dist < radius) {
                vec2 k = mix(pixA1.zw, pixB1.zw, s);
                float kNorm = length(k); // ||ki||

                float theta = mix(pixA2.x, pixB2.x, s) + dot(k, (vertPos2D - projectedPoint));
                float amplitude = mix(pixA2.w, pixB2.w, s);
                
                // Noyau d'atténuation
                float psi = 0.5 * (1.0 + cos(3.14159265 * (dist / radius)));

                rawElevationSum += (amplitude * psi) * sin(theta);

                totalSteepness += (amplitude * psi) * kNorm;
            }
        }
    }

    // application de l'Équation 29 (Soft-clamping)
    float sc = 3.0; // Seuil de cambrure s_c défini par le papier
    if (totalSteepness > 0.0001) {
        float clampFactor = (sc / totalSteepness) * tanh(totalSteepness / sc);
        return rawElevationSum * clampFactor;
    }

    return rawElevationSum;
}

void main() {
    vec3 transformed = position;
    vec2 vertPos2D = position.xz;

    // 1. Calcul de la hauteur au sommet actuel
    float totalElevation = calculateElevation(vertPos2D);
    transformed.y += totalElevation;

    // 2. Différences finies pour le calcul des tangentes (epsilon de 0.1 mètre)
    float eps = 0.1;

    // Hauteur au sommet légèrement décalé en +X et -X
    float hX1 = calculateElevation(vertPos2D + vec2(eps, 0.0));
    float hX2 = calculateElevation(vertPos2D - vec2(eps, 0.0));

    // Hauteur au sommet légèrement décalé en +Z et -Z
    float hZ1 = calculateElevation(vertPos2D + vec2(0.0, eps));
    float hZ2 = calculateElevation(vertPos2D - vec2(0.0, eps));

    // 3. Dérivées partielles (pente) selon X et Z
    float dHdx = (hX1 - hX2) / (2.0 * eps);
    float dHdz = (hZ1 - hZ2) / (2.0 * eps);

    // 4. Assemblage de la vraie normale inclinée
	// PEUt on eviter les 4 appel de calculateElevation et claculer la normal avec "∇𝜂≈−𝐴𝐤sin(𝜃)" ?
    vec3 trueNormal = normalize(vec3(-dHdx, 1.0, -dHdz));

    vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
    vViewPosition = -mvPosition.xyz;

    // 5. Transformation de la nouvelle normale
    vNormal = normalMatrix * trueNormal;

    gl_Position = projectionMatrix * mvPosition;
}
