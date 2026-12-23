import * as THREE from 'three';

export function bindValvePose(body: THREE.Object3D) {
  const drain = body.name === 'VALVE_DRAIN';
  const wheel = body.getObjectByName(body.name + (drain ? '_HANDLE' : '_WHEEL'));
  const stem = drain ? undefined : body.getObjectByName(body.name + '_STEM');
  if (!wheel || (!drain && !stem)) {
    throw new Error(`Falta un pivote de ${body.name} en el banco de Blender.`);
  }

  const wheelRest = wheel.quaternion.clone();
  const stemRest = stem?.position.clone();
  const { travelM, pitchM, fixedOpen, angleRad } = body.userData;
  const setOpening = (opening: number, bounce = 0) => {
    const value = fixedOpen ? 1 : THREE.MathUtils.clamp(opening, 0, 1);
    wheel.quaternion.copy(wheelRest);
    if (stem && stemRest) {
      const travel = travelM * (value - 1);
      wheel.rotateY(2 * Math.PI * travel / pitchM + bounce);
      stem.position.copy(stemRest);
      stem.translateY(travel);
    } else {
      wheel.rotateY(angleRad * value + bounce * 0.55);
    }
  };
  return { wheel, setOpening };
}
