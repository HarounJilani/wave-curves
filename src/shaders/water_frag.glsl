uniform vec3 uLightDirection; 
uniform vec3 uSkyColor;      
uniform vec3 uPoolMin;        
uniform vec3 uPoolMax;        
uniform sampler2D uFloorTexture;
varying vec3 vWorldNormal;
varying vec3 vWorldPosition;


float intersectPoolBox(vec3 ro, vec3 rd, vec3 bMin, vec3 bMax) 
{
    // on evite la division par zéro si le rayon est parallèle à un axe
    vec3 safeRd = rd + vec3(equal(rd, vec3(0.0))) * 1e-6; 
    vec3 invRd = 1.0 / safeRd;

    vec3 t1 = (bMin - ro) * invRd;
    vec3 t2 = (bMax - ro) * invRd;

    // on prend la distance de sortie positif sur chaque axe, puis la plus proche
    vec3 tMax = max(t1, t2);
    return min(tMax.x, min(tMax.y, tMax.z));
}

vec3 shadePoolSurface(vec3 pHit, vec3 bMin, vec3 bMax, vec3 L) 
{
    float eps = 0.02;
    vec3 wallNormal;
    vec3 albedo;

    if (pHit.y <= bMin.y + eps)  // on a touché le fond
    {
        wallNormal = vec3(0.0, 1.0, 0.0); // fond : normal vers le haut
        vec2 uv = ((pHit.xz / 10.0) + 0.5) * 4.0;
        albedo = texture2D(uFloorTexture, uv).rgb;
    } 
    else 
    {
        albedo = vec3(0.549, 0.745, 0.796);
        if (abs(pHit.x - bMin.x) < eps)      wallNormal = vec3( 1.0, 0.0,  0.0);
        else if (abs(pHit.x - bMax.x) < eps) wallNormal = vec3(-1.0, 0.0,  0.0);
        else if (abs(pHit.z - bMin.z) < eps) wallNormal = vec3( 0.0, 0.0,  1.0);
        else                                 wallNormal = vec3( 0.0, 0.0, -1.0);
    }

    float diff = max(dot(wallNormal, L), 0.0);
    return albedo * (0.75 + 0.35 * diff);
}

float G1(float x, float k) 
{
    return x / (x * (1.0 - k) + k);
}

// fonction de masquage/ombrage de  Smith
float G(float NdotV, float NdotL, float roughness) 
{
    float k = ((roughness + 1.0) * (roughness + 1.0)) / 8.0;
    return G1(NdotV, k) * G1(NdotL, k);
}

void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 L = normalize(uLightDirection);

    // vecteur incident (camera -> surface) et vectuer vue (surface -> camera)
    vec3 I = normalize(vWorldPosition - cameraPosition);
    vec3 V = -I;

    // 1 : refraction (Snell-Descartes, n_air / n_eau = 0.75)
    vec3 T = refract(I, N, 0.75);
    float tHit = intersectPoolBox(vWorldPosition, T, uPoolMin, uPoolMax);
    tHit = max(tHit, 0.0);
    vec3 pHit = vWorldPosition + T * tHit;

    // on determine la couleur du carrelage + absorption lumineuse
    vec3 poolColor = shadePoolSurface(pHit, uPoolMin, uPoolMax, L);
    vec3 sigma = vec3(0.42, 0.14, 0.06);
    vec3 refractColor = poolColor * exp(-sigma * tHit);

    // 2 : reflexion du ciel
    vec3 R = reflect(I, N);
    vec3 horizonColor = vec3(0.85, 0.92, 0.98);
    vec3 reflectColor = mix(horizonColor, uSkyColor, clamp(R.y * 1.5, 0.0, 1.0));

    // 3 : fresnel (approximation de Schlick, F0 = 0.02) F0 +(1-F0)*(1-cos(theta)^5) 
    float cosTheta = max(dot(N, V), 0.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - cosTheta, 5.0);

    // 4 : spéculaire par le brdf de Cook-Torrance 
    vec3 H = normalize(L + V);
    float NdotH = max(dot(N, H), 0.0);
    float NdotL = max(dot(N, L), 0.001);
    float NdotV = max(dot(N, V), 0.001);

    float roughness = 0.08;
    float a = roughness * roughness;
    float a2 = a * a;
    float denom = (NdotH * NdotH) * (a2 - 1.0) + 1.0;
    float D = a2 / (3.14159265 * denom * denom); // GGX normal distrubtion
    float G_val = G(NdotV, NdotL, roughness);
    float spec = (D * fresnel * G_val) / (4.0 * NdotL * NdotV); // la partie spéculaire avec la brdf

    vec3 color = mix(refractColor, reflectColor, fresnel) + vec3(1.0) * spec * 0.12;
    gl_FragColor = vec4(color, 1.0);
}