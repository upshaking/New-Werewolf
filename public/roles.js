'use strict';

const GOOD_WIN = '等场上只剩好人阵营时获胜。已经出局的好人也计为获胜。';
const WOLF_WIN = '等场上只剩狼人阵营时获胜。黑狼营与白狼营共享胜负，已经出局的狼人也计为获胜。';
const COUPLE_WIN = '你和伴侣必须同时活到最后，且场上只剩你们两人。两人继续持有原身份技能，一方出局会使另一方殉情。';
const WOLF_ACTION = '每晚只看到同营队友，并在本营回合投票选刀。每营最多选中一人，最高票平票则本营空刀。可以选中另一营的狼人。';

const ROLES = {
  villager: {
    name: '平民', camp: '好人', win: GOOD_WIN,
    skill: '平民没有夜间技能。白天通过发言、投票和已公开的信息找出狼人。',
  },
  seer: {
    name: '预言家', camp: '好人', win: GOOD_WIN,
    skill: '每晚可查验一名其他存活玩家，得到「狼人」或「非狼人」的结果。结果只取决于底牌，黑白两营都显示为狼人。',
  },
  witch: {
    name: '女巫', camp: '好人', win: GOOD_WIN,
    skill: '全局可用一瓶解药和一瓶毒药，每晚最多用一瓶。解药救当夜的一名狼刀目标，不能自救。毒药可毒死一名其他存活玩家。解药用完后不再看到新刀口。若守卫同夜也守护被救者，该玩家仍出局。',
  },
  guard: {
    name: '守卫', camp: '好人', win: GOOD_WIN,
    skill: '每晚可守护一名存活玩家、守护自己或空守。不能连续两晚守同一人。守护抵挡当夜狼刀，和女巫的解药同时作用于同一个刀口时，被守救者仍出局。',
  },
  hunter: {
    name: '猎人', camp: '好人', win: GOOD_WIN,
    skill: '因狼刀、放逐或黑狼王技能出局时，可以开枪带走一名存活玩家。若死因包括毒杀、白狼王自爆或殉情，则无法开枪。',
  },
  idiot: {
    name: '白痴', camp: '好人', win: GOOD_WIN,
    skill: '第一次被白天投票放逐时自动公开身份并留在场上。此后仍可发言，失去白天投票权。再次被放逐或因其他死因出局时照常结算。',
  },
  cupid: {
    name: '丘比特', camp: '好人',
    win: '通常随好人获胜。若把自己和一名狼人连成了情侣，你们组成情侣阵营，必须共同留到最后且场上只剩你们两人。',
    skill: '首夜挑选两名不同的存活玩家成为情侣，可以选自己。相同阵营的情侣沿用原阵营胜负，好人与狼人组成独立的情侣阵营。情侣各自保留原技能，白天不能投票放逐伴侣，一方出局会使另一方殉情。',
  },
  blackKing: {
    name: '黑狼王', camp: '黑狼营', win: WOLF_WIN,
    skill: `${WOLF_ACTION} 出局时可以带走一名存活玩家，技能会在判定胜负前结算。`,
  },
  blackWolf: {
    name: '黑狼', camp: '黑狼营', win: WOLF_WIN, skill: WOLF_ACTION,
  },
  whiteKing: {
    name: '白狼王', camp: '白狼营', win: WOLF_WIN,
    skill: `${WOLF_ACTION} 存活时可在昼夜主动自爆，指定另一名存活玩家与你同时出局。其他死因无法发动自爆。`,
  },
  whiteWolf: {
    name: '白狼', camp: '白狼营', win: WOLF_WIN, skill: WOLF_ACTION,
  },
};
