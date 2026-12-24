import { expect, it } from 'vitest';
import { inspectResources } from './resourceInspector';
import { fragments, castPlan, bindings } from './castPlan';

it('keeps named roles and disabled traits out until reviewed, preserving literal lore conditions', async () => {
  const reports = await inspectResources([new File([JSON.stringify({spec:'chara_card_v2',data:{
    name:'Lin',description:'Lin is a guard. He hates tea.',scenario:'Rain',first_mes:'Hi {{char}}',
    character_book:{entries:[{keys:['bell'],content:'Gate',insertion_order:12},
      {constant:true,enabled:false,content:'Secret'},{constant:true,content:'<script>run()</script>'}]},
  }})], 'test.json')]);
  const rows = fragments(reports);
  expect(bindings('Lin meets Linette', ['Lin'])).toContain('Lin');
  const plan = castPlan('Station',rows,false);
  expect(plan.entries.map(e=>e.text)).toEqual(['Rain','Hi {{char}}','Gate']);
  expect(plan.entries[2]).toMatchObject({constant:false,keys:['bell'],order:12});
  expect(JSON.stringify(plan)).not.toContain('Secret');
});
