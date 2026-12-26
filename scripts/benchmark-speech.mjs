import {writeFileSync} from 'node:fs';
import {reviewSamples} from './review-speech.mjs';
import {requestTurn} from '../src/application/turn-client.mjs';
import {evaluate,report,summary} from '../src/evals/conversation-benchmark.mjs';

async function score(split){
  if(!['dev','holdout'].includes(split)||process.argv.length!==3)throw Error();
  const data=reviewSamples('build');
  const dialogs=data[split];
  if(!dialogs.length){
    console.error('No approved conversations in this split. Review more examples before scoring.');
    process.exitCode=2;
    return;
  }
  const stats=summary();
  const {failures,misses}=await evaluate(requestTurn,dialogs,true,stats);
  if(split==='dev')writeFileSync('work/speech/dev-failures.json',JSON.stringify({failures,misses},null,2),{mode:0o600,flag:'wx'});
  const metrics=report(stats);
  console.log(JSON.stringify({split,...metrics,unexpectedDeferrals:misses.length,
    wholePct:+(100*metrics.whole/metrics.dialogs).toFixed(1)},null,2));
  if(metrics.wrong||metrics.correct*100<metrics.turns*85)process.exitCode=1;
}

score(process.argv[2]).catch(()=>{
  console.error('Could not score speech examples. Check the split, labels and permissions.');
  process.exitCode=2;
});
