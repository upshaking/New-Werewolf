# 狼人杀改

网页端多人桌游规则。玩家从首夜开始，在夜间使用角色技能，在白天通过发言和投票找出对手。

## 启动和联机

需要 Node.js 20 或更新版本。项目无需安装第三方依赖，在项目目录运行以下任一命令。

```sh
npm start
```

```sh
node server.js
```

1. 房主在浏览器打开 `http://localhost:3000`，输入昵称创建房间，按需启用警长。
2. 把房间号或邀请链接发给其他玩家。同一房间的昵称必须不同。局域网内的玩家用房主电脑的局域网 IP 访问，例如 `http://192.168.1.10:3000`，再填昵称和房间号加入。跨网络联机时，所有玩家需能访问同一个服务地址。
3. 座位满 13 人后，房主启动对局。每位玩家在自己的浏览器上抽牌、翻看身份并确认，再执行技能、文字发言和投票。对局结束后公开所有身份，房主可以用同一房间的 13 个座位再开一局。

行动时限可设为 5 至 180 秒，默认 45 秒。发言时限可设为 5 至 300 秒，默认 60 秒。房间和对局记录保存在服务进程内，重启服务会清空。保留登录状态的浏览器刷新页面或重新打开原地址时可恢复座位。

### 人机模式和角色图鉴

首页可以创建房间、输入房间码加入、开始人机模式、查看规则或打开角色立绘图鉴。封面会随机展示角色牌。发牌后，在自己的牌面左上角打开「身份介绍」，可查看身份技能和本局获胜条件。桌面右侧的座位栏按座位号排列，可以独立滚动查看。

人机模式由一名玩家与 12 位人机组成，使用同样的 13 人牌组和结算规则。人机会进行夜间行动、发言、竞选和投票，玩家可以开启警长。人机依据自己的私有信息和场上公开信息行动。出局后可以继续观战，也可以重新发牌。

### 发布可分享的网址

跨网络联机可以把项目部署成 Render Web Service。先将项目放到有权使用的 Git 仓库，再在 Render 创建 Blueprint 并选择该仓库。根目录的 [render.yaml](render.yaml) 已设置 Node.js 启动命令和免费单实例。部署成功后，从 Render 控制台复制分配的 HTTPS 网址。进入网页创建房间后，页内的邀请链接会带上房间码。 [Render 部署文档](https://render.com/docs/infrastructure-as-code)

免费实例空闲 15 分钟后会休眠，下次访问需要等待唤醒。房间存在该实例的内存中，休眠和重启都会清空已有房间。 [Render 免费实例说明](https://render.com/docs/free)

身份牌示例见 [白狼王牌面](public/assets/white-wolf-king.png)。

新版 ImageGen 立绘图集 [平民与神职](public/assets/roles-a-v2.png) 和 [丘比特与狼营](public/assets/roles-b-v2.png) 使用了背面远景、俯拍、侧脸特写、低机位和全身动作等构图。白狼王保留正面构图。

<details>
<summary>新版角色立绘的 ImageGen 提示</summary>

```text
Use case: stylized-concept role art texture atlas for an original Chinese dark-fantasy tabletop game.
Create SQUARE edge-to-edge illustration sheet, exactly 3 equal columns × 2 equal rows. Each tile is a flawless portrait 2:3 ratio. Hard straight divisions exactly at 33.333%, 66.667% and 50%. No outer border, gaps, gutters, labels, UI, text or lettering. Do not let any subject straddle tile boundaries. Six different high quality original figures in engraved painterly realistic fantasy illustration, textured brushwork, subdued lush colors, cinematic light. The point is not to reuse camera angles.
Row one left: a peasant with lantern carrying it uphill, captured in a wide full body back three-quarter shot, looking back only in silhouette, warm muddy dusk landscape. Row one center: a seer in overhead oblique bird's-eye view bent over a glowing crystal ball and extending a hand, angled away from camera, teal moonlight, face visible in profile rather than front. Row one right: a witch in strict side profile facing right, tight over-shoulder crop with a raised potion, smoky violet workshop light.
Row two left: a standing guard seen from an extreme low angle near ground, wide shield sweeping diagonally across the scene, glacial light. Row two center: a ranger hunter in mid-motion seen from behind a tree in a distant eye-level full body side shot walking across the frame leftwards, russet fall colors, fabric and forest as emphasis. Row two right: a harmless village jester in an off-center diagonal mid shot facing up-left, personality conveyed through a crooked cap and exuberant gesture, orange firelight against deep wine tones.
Per-tile subject legibility is essential when cropped independently, avoid identical bust portraits and straight front faces. All generated art original; no logos, watermarks, type or frame.

Use case: stylized-concept role illustration texture atlas for an original Chinese dark-fantasy tabletop game.
Make an exact PORTRAIT 2:3 overall full-bleed illustration sheet consisting of 2 identical-width columns by 2 identical-height rows. Each tile is individually 2:3 portrait. Divisions exactly at 50% width and height, no whitespace, labels, borders, grids, gutters or letters. Art ends cleanly at each tile edge. Cohesive painterly engraved fantasy card art with realistic lighting, strong brush texture, no blood or gore. Deliberately vary camera viewpoint, framing and subject silhouette; no symmetrical frontal busts.
Top left Cupid: original adult silver-winged archer in a diagonal dramatic cropped gesture while viewed from above and from the back/side, looking left down along the bow, wine-red late afternoon light.
Top right Black Wolf King: regal giant black wolf with dark metal crown, extremely low angle from behind left shoulder, three-quarter profile with muzzle pointed to the upper right, strong golden rim light and smoky atmospheric framing. Crown and angle distinguish it from an ordinary black wolf.
Bottom left ordinary Black Wolf: crouched dark-furred four-legged wolf seen from slightly elevated full-body side view with its body along a fallen log; snowy forest, muted leafy green evening floor, no crown no clothes.
Bottom right ordinary White Wolf: moon-white wolf in a distant dynamic leaping profile between winter trees, camera side-on and slightly below with a wide full-body silhouette against blue open snow; no crown no clothes.
High quality original art, all four tiles clearly separated. No numbers, captions, text, frame, signs or watermark.
```

</details>

<details>
<summary>白狼王牌面的 ImageGen 提示</summary>

```text
Use case: stylized-concept tabletop card. Create a single original Chinese tabletop Werewolf identity card as a full-bleed, flat front-on portrait face, a narrow 2:3 aspect ratio. The card should fill the entire picture with clean square canvas edges, no shadows outside the card, no hands, no mockup, no surrounding background. Dark fantasy editorial illustration. The central figure is a solemn regal white wolf king, recognizably a white wolf with piercing cool blue eyes, a simple worn silver coronet and a midnight cloak, looking toward the viewer. A faint lunar halo and sparse misty fir forest provide depth, blue silver light against inky violet, charcoal and warm aged brass fine frame lines. Tactile engraved paper, detailed fur, restrained decoration, confident composition and excellent readability at small size. In the bottom 22% place a clean near-black nameplate with ONE clearly written Simplified Chinese title only, exact text "白狼王", centered in elegant bold ivory Chinese lettering, with generous breathing room. The wolf's face, crown, and silhouette take priority in the artwork. No other text, no logo, no numbers, no watermark. This is a new role-card design independent of existing commercial game designs.
```

</details>

## 1. 开局配置

默认使用 **13 人局**。房主在开局前设置各阶段时限，并选择是否启用警长，默认关闭。设置在开始抽牌后锁定。启用时，警长由首日竞选产生，任何阵营都可以担任。关闭时直接跳过竞选，本局无警徽与警长加权票。

| 阵营 | 人数 | 身份 |
| --- | ---: | --- |
| 好人 | 9 | 平民 ×3，预言家、女巫、守卫、猎人、白痴、丘比特各 ×1 |
| 狼人 · 黑狼营 | 2 | 黑狼王、黑狼各 ×1 |
| 狼人 · 白狼营 | 2 | 白狼王、白狼各 ×1 |

黑、白狼营共享狼方胜负。每只狼开局只看到自己的营和同营队友。两营夜里分开行动，可以误杀另一营的狼。

### 开局抽牌

网页洗好 13 张盖着的身份牌。每人从牌阵中选择一张，已经被选中的牌会移出可选范围。抽牌结果只对本人可见。抽完后翻开自己的牌，再点「确认已查看」。所有玩家确认或确认时限结束后，主持人才宣布首夜开始。抽牌超时的玩家由网页从剩余牌中随机补发。人机局由真人先选，然后电脑玩家抽牌。

## 2. 角色与技能

| 身份 | 技能 |
| --- | --- |
| 平民 | 没有夜间技能，白天可以发言和投票。 |
| 预言家 | 每晚可以查验一名其他存活玩家，得到「狼人」或「非狼人」的结果。黑狼和白狼均显示为狼人，好人和丘比特均显示为非狼人。 |
| 女巫 | 全局有一瓶解药和一瓶毒药，每晚最多用一瓶。解药可以救当晚一个狼刀目标，女巫不能自救。毒药可以毒死一名其他存活玩家。 |
| 守卫 | 每晚可守护一名存活玩家，包括自己，也可空守。不能连续两晚守护同一人，中间空守一晚后可再次守护同一人。守护只对普通狼刀生效。 |
| 猎人 | 因狼刀、白天放逐或黑狼王带走而死亡时，可以开枪带走一名其他存活玩家。毒杀、白狼王自爆带走和殉情均不能开枪。同批死亡同时有狼刀和毒杀时，猎人不能开枪。 |
| 白痴 | 第一次被白天投票放逐时自动公开身份，免除这次放逐。翻牌后保留发言权，失去所有白天投票权。再次被放逐或因其他死因出局时，照常结算。 |
| 丘比特 | 底牌为好人。首夜从存活玩家中选出两名不同的玩家组成情侣，可以选自己作为其中一人。 |
| 黑狼、白狼 | 在自己营的夜间回合内与同营存活队友一起选狼刀目标。 |
| 黑狼王 | 参与黑狼营夜间选刀。死亡时可以带走任意一名其他存活玩家。狼刀、毒杀、放逐、被技能带走和殉情都会触发此能力。 |
| 白狼王 | 参与白狼营夜间选刀。对局开始后，只要活着，就可以在白天或夜晚主动自爆，选择任意一名其他存活玩家与自己一同出局。因其他原因出局后不能补爆。 |

### 情侣

- 配对后，网页分别向两位情侣显示对方的座位和昵称。对方的具体角色仍保密。丘比特的配对界面只显示所选玩家的座位和昵称。
- 两名情侣保留原身份技能。同阵营两人相恋时，各自沿用原阵营的胜负条件。黑狼与白狼相恋仍属同阵营，两营的队友名单各自保密。
- 好人与狼人相恋时，两名情侣组成独立的情侣阵营。狼方情侣仍能参加自己的狼营选刀，预言家的查验结果仍取决于玩家底牌。丘比特是否加入情侣阵营取决于自己是不是这对人狼情侣之一。
- 任意一方死亡，另一方立即殉情。情侣可以照常发言，白天的放逐票和放逐复投不能投给伴侣。

## 3. 夜晚流程

首夜按 **丘比特牵线并通知情侣 → 守卫 → 黑狼营 → 白狼营 → 女巫 → 预言家 → 夜间结算** 执行。从第二夜起跳过牵线。主持口令会在所有玩家的公屏上弹出，包括「天黑请闭眼」、各角色或狼营的「请睁眼」和「天亮了，请睁眼」。口令使用角色名或营名，具体座位与行动结果按各角色的权限显示。

1. **守卫选人。** 守护对象只有守卫自己可见。
2. **黑、白狼营分开选刀。** 同营存活玩家各投一票，可弃权，可选本营以外的任意存活玩家。每营得票唯一最高的人是该营的刀口。最高票平票时，该营重新投票，直到出现唯一最高票或没有有效票。没有有效票或该营无人存活时，该营当晚空刀。选票、复投提示和刀口只在本营内可见。
3. **女巫用药。** 解药尚在时，女巫看到两营提交的存活刀口名单。相同目标合并成一个刀口，名单不显示哪一营出刀、目标中了几刀或守卫守了谁。若两营刀中不同人，女巫只能从中选一人救。解药用过后，女巫不再看到刀口，仍可使用剩余的毒药。
4. **预言家查验。** 查验结果仅预言家本人可见。
5. **统一结算普通夜间行动。** 夜里被狼营选中时，玩家仍可以完成当晚的行动。白狼王自爆及其连锁造成的立即出局，会阻止出局者继续提交行动。已经确认的技能和已锁定的狼刀保留，目标若已出局则不再重复结算。

### 狼刀、守护和解药

两营刀口先合并去重，再对每名中刀者分别判定。

| 守卫守护 | 女巫用解药 | 狼刀结算 |
| --- | --- | --- |
| 否 | 否 | 死亡 |
| 是 | 否 | 活着 |
| 否 | 是 | 活着 |
| 是 | 是 | **死亡，解药照常消耗** |

毒药、放逐、技能带走和殉情独立结算，守护和解药挡不住这些死因。例如，两营都刀 5 号，只产生一个刀口，单靠守护就能护住 5 号。如果女巫同时救了 5 号，5 号仍然死亡。

## 4. 白天流程

1. **公布死讯。** 网页公布尚未公告的夜间出局名单。无人出局时宣布平安夜。首夜出局者可留遗言，从第二夜起夜间出局者无遗言。白天出局者可留遗言。遗言结束后进入下一环节。
2. **首日竞选警长（可选）。** 开启警长时，首日晨报和遗言结束后，存活玩家可以报名并依次竞选发言。未报名且有投票资格的存活玩家每人一票，可弃权。唯一得票最高且至少得一票的候选人当选。最高票平票时，仍由这些未报名玩家在平票候选人之间复投一次。无人报名、某轮无人获得有效票或复投仍平票时，本局无警长。关闭警长时跳过本步。
3. **发言。** 警长选定发言方向，其他玩家按照座位顺序依次发言，警长最后总结。无警长时，从最小存活座位号开始，按座位号递增发言。
4. **放逐投票。** 有投票资格的存活玩家各投一票，可弃权、不可投自己。持有警徽且有投票资格的玩家按 1.5 票计。投票结束后公布票型，唯一最高且得票大于零的玩家被放逐。最高票相同时，平票玩家先各发言一次，其余有投票资格的存活玩家在这些平票玩家中复投。复投仍平票或无人得票，今天无人放逐。白痴翻牌免死也会用掉当天的放逐机会，当天不再重投。白痴如果持有警徽，仍可安排发言顺序，出局后照常处理警徽。
5. **转入下一夜。** 出局事件先处理殉情、死亡技能和胜负。如果游戏继续，处理遗言、警徽移交后入夜。警长出局时可以把警徽交给一名其他存活玩家，也可以撕掉警徽。本局不再补选。

## 5. 自爆与死亡连锁

**白狼王自爆**是本局唯一的主动自爆技能，可以在竞选、发言、投票、遗言、夜间行动和其他技能结算时提交。网页按操作确认顺序处理，已经结算的行动不回退。白狼王提交成功后，公开白狼王身份及带走对象，两人立即出局。目标在确认前已经出局时，仍存活的白狼王可以重新选择。若没有其他存活玩家，可只让自己出局。

- **白天自爆**会结束当天尚未完成的竞选、讨论和放逐投票。已经确认的放逐照常结算。死亡连锁、胜负、遗言和警徽处理完毕后，若游戏仍在继续，直接入夜。竞选被打断且警长尚未产生时，本局无警长。
- **夜间自爆**立即处理出局和连锁，然后继续本夜剩余行动。自爆者和被直接带走者当场公告，其余夜间死讯等到天亮公布。胜负等到整夜结算完毕后再判定。

**死亡连锁**按以下顺序处理。

1. 同一批直接死亡的玩家同时出局。一人同时命中多个死因时只出局一次，保留全部直接死因。
2. 若死者有仍存活的伴侣，先让伴侣殉情，再处理带人技能。双方同批直接死亡时，按各自的直接死因结算。
3. 黑狼王和可以开枪的猎人按座位号从小到大决定是否带人。每次选定目标后，立即处理新增死亡和殉情。新触发的死亡技能加入待处理名单，再按座位号继续。每个死亡技能本局最多发动一次，只能选择当前仍存活的人。
4. 等死亡技能和殉情全部处理完，再检查胜负。对局继续时才处理该批玩家的遗言和警徽。

例如，黑狼王被女巫毒死，仍可以带走别人。如果他带走猎人，且猎人没有其他禁枪死因，猎人可以接着开枪。如果黑狼王与一名玩家相恋，黑狼王死后先结算伴侣殉情，黑狼王要从其余存活者中选择目标。

## 6. 胜负判定

各阵营采用**屠城**。先完成当前的殉情和死亡技能。白天在出局事件结束后判定，夜晚在整夜结算后判定。只有好人、狼人、情侣三个胜利阵营中的一个还存活时，对局结束。

| 结果 | 条件 |
| --- | --- |
| 好人胜利 | 场上只剩归属好人阵营的玩家。 |
| 狼人胜利 | 场上只剩归属狼人阵营的玩家。黑、白狼营合算，任一营可以独自完成狼方胜利。 |
| 情侣胜利 | 场上只剩组成独立情侣阵营的两名恋人。 |
| 和局 | 所有玩家都已出局。 |

还有两个以上阵营存活时，继续游戏。好人或狼人获胜时，所属获胜阵营中已经出局的玩家也一同获胜。

### 丘比特怎么赢

| 丘比特的配对情况 | 丘比特的胜利条件 |
| --- | --- |
| 丘比特把自己和一名狼人连成情侣 | 丘比特加入情侣阵营。自己与伴侣活到最后、场上只剩两人时获胜。 |
| 丘比特给其他两人牵线，或把自己与另一名好人连成情侣 | 丘比特留在好人阵营。好人获胜时，丘比特即使已经出局也获胜。如果给其他两人牵成了人狼情侣，丘比特与其他好人一样，是这对情侣达到独占存活前必须淘汰的对手。 |

## 7. 网页桌规

- **公开信息**包括已公告的出局名单、发言顺序、白天轮次结束时的票型、启用警长时的警徽状态，以及规则要求公开的技能。常规死讯不翻身份。白痴免除放逐时公开身份。黑狼王带人和猎人开枪时，发动者和被带走者随相关死讯一并公布。全局结束后公开所有身份和阵营归属。
- **私有信息**只发给有权限的玩家。非当前行动者在夜里看到等待界面。出局玩家退出普通发言、投票和夜间行动，只能完成规则允许的遗言、死亡技能或警徽移交。
- **超时处理**按房间开局前设置的时间执行。发言超时自动换人，投票超时视为弃权，其他技能超时视为放弃，警徽移交超时视为撕徽。首夜丘比特超时，由网页从存活玩家中随机选两人配对，丘比特本人也可能被选中。

## 规则参考

基础角色、警长、遗言和情侣殉情参考常见狼人杀玩法。具体结算以上述房规为准。 [《狼人杀》玩法规则](https://langrensha.com/wanfa/guize/2017/10/18/26899_719311.html) · [《米勒山谷狼人》规则书](https://www.zygomatic-games.com/wp-content/uploads/2020/04/werewolvesofmillershollow_en_rules_compressed.pdf#page=6)
