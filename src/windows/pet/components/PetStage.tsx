import { useEffect, useState } from 'react';
import { t } from '../../../shared/i18n';
import { loadPetVisualStyle, subscribePetVisualStyle, type PetVisualStyle } from '../../../shared/pet/petVisualStyle';
import type { PetRendererProps } from '../../../shared/pet/petRenderer';
import { ParticleCanvas } from '../../../shared/pet/ParticleCanvas';
import { ModelStageBoundary } from '../../../shared/ui/ModelStageBoundary';
import { Live2DStage } from './Live2DStage';
import { Model3DStage } from './Model3DStage';

export function PetStage(props: PetRendererProps) {
  const [style, setStyle] = useState<PetVisualStyle>(() => loadPetVisualStyle());
  useEffect(() => subscribePetVisualStyle(setStyle), []);

  if (style !== 'live2d' && style !== 'model3d') return <ParticleCanvas {...props} />;
  const Renderer = style === 'live2d' ? Live2DStage : Model3DStage;
  return <ModelStageBoundary key={style} fallback={retry => <>
    <ParticleCanvas {...props} />
    <button type="button" data-pet-fallback onClick={retry}>{t('pet.retryStage')}</button>
  </>}>
    {fail => <Renderer {...props} onFailure={fail} />}
  </ModelStageBoundary>;
}
