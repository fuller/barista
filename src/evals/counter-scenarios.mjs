const drinks=[
  ['latte','407:Hot'],['iced latte','407:Iced'],['mocha','408:Hot'],['iced mocha','408:Iced'],
  ['cappuccino','409:Hot'],['flat white','565:Hot'],['chai latte','466:Hot'],['iced chai latte','466:Iced'],
  ['caramel macchiato','413:Hot'],['iced caramel macchiato','413:Iced'],
  ['americano','406:Hot'],['iced americano','406:Iced'],['cold brew','2121255:Iced'],
  ['iced coffee','2123863:Iced'],['pink drink','2122275:Iced']
];
const sizes=['Tall','Grande','Venti'];
const add=(identity,size,instructions=[])=>({type:'add-menu',identity,size,instructions});
const edit=(index,changes)=>({type:'update-menu',itemId:'menu-'+index,changes});

export function* counterScenarios(){
  const leads=['Could I grab','Can we get','Hey there, can I have','I’d like','I’ll take','Um, could you do','Let me get','Can I just do','I’ll go with','May I please order'];
  for(const [n,[name,id]] of drinks.entries()){
    for(const [i,lead] of leads.entries()){
      const size=sizes[(n+i)%3];
      yield ['conversation',[],lead+' a '+size.toLowerCase()+' '+name+(i%2?', please.':'?'),[add(id,size)]];
    }
    for(const size of sizes){
      const other=size==='Venti'?'Tall':'Venti';
      for(const repair of ['actually make it a','no wait, make that a','sorry, a']){
        yield ['correction',[],'A '+size+' '+name+', '+repair+' '+other,[add(id,other)]];
      }
      const line=add(id,size);
      for(const lead of ['Do not add','I didn’t ask for','Don’t get me']){
        yield ['negation',[line],lead+' another '+size+' '+name,null];
      }
      for(const lead of ['How much is','Does he want','I heard someone say']){
        yield ['background',[],lead+' a '+size+' '+name+'?',null];
      }
      for(const text of ['make it a '+other,'remove the '+name,'make the '+name+' a '+other]){
        yield ['ambiguity',[line,add(id,other)],text,null];
      }
      for(const position of ['first','second','last']){
        const target=position==='first'?1:2;
        yield ['target',[line,add(id,size)],'make the '+position+' item a '+other,[edit(target,{size:other})]];
      }
    }
  }

  for(const [name,id] of drinks.slice(0,10)){
    for(const size of sizes){
      for(const note of ['oat milk','almond milk','soy milk','nonfat milk','two pumps of hazelnut']){
        yield ['ingredient',[],'a '+size+' '+name+' with '+note,[add(id,size,[note])]];
      }
    }
  }
  for(const [name,id] of drinks.filter(([,id])=>/^(407|408|409|413|565|406):/.test(id))){
    for(const size of sizes){
      for(const [phrase,note] of [['an extra shot','extra shot'],['two extra shots','2 extra shots'],['vanilla syrup','vanilla syrup'],['caramel drizzle','caramel drizzle'],['two pumps of hazelnut','2 pumps hazelnut']]){
        if((note==='vanilla syrup'||note==='caramel drizzle')&&id.startsWith('413:'))continue;
        yield ['pricing',[],'a '+size+' '+name+' with '+phrase,[add(id,size,[note])]];
      }
    }
  }

  for(const lead of ['','one ','Can I get a ','I want a ','Could I have a ']){
    for(const end of ['',' please',' thanks']){
      for(const [heard,id,size,notes] of [
        ['trenti cold brew','2121255:Iced','Trenta'],['trent a iced coffee','2123863:Iced','Trenta'],
        ['trend to pink drink','2122275:Iced','Trenta'],['grand day caramel marshmallow','413:Hot','Grande'],
        ['grande caramel marshyato','413:Hot','Grande'],['tall American','406:Hot','Tall'],
        ['venti iced Americana','406:Iced','Venti'],['grand day ice oat meal latte','407:Iced','Grande',['oat milk']],
        ['tall ice latte','407:Iced','Tall'],['grande ice mocha','408:Iced','Grande']
      ])yield ['transcription',[],lead+heard+end,[add(id,size,notes)]];
    }
  }
}
