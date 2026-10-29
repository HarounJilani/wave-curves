uniform vec3 uLightDirection; // direction VERS la lumière, en view space, normalisée
uniform vec3 uWaterColor;
uniform vec3 uSkyColor;

varying vec3 vNormal;
varying vec3 vViewPosition;

void main() {
    vec3 N = normalize(vNormal);
    vec3 L = normalize(uLightDirection);
    vec3 V = normalize(vViewPosition);

    // --- Diffuse (Lambert) ---
    float diff = max(dot(N, L), 0.0);

    // --- Spéculaire (Blinn-Phong) ---
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 64.0);

    // --- Fresnel simple (plus rasant = plus réfléchissant/clair) ---
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

    vec3 baseColor = mix(uWaterColor, uSkyColor, fresnel);
    vec3 ambientColor = uWaterColor * 0.9999;
    vec3 color = ambientColor + (baseColor * (0.45 + 0.55 * diff)) + (vec3(1.0) * spec * 0.6);
    gl_FragColor = vec4(color, 1.0);
}
