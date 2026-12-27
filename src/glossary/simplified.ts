/**
 * Which simplified characters stand for which traditional ones.
 *
 * Data, read only by `traditional.ts`. An entry here is *rewritten* in finished
 * prose without asking, so the bar is that no traditional text would ever use
 * the character on the left, and that there is one answer on the right. The two
 * kinds that fail it are below: `AMBIGUOUS` is left alone, and `BY_NEIGHBOUR`
 * is guessed at and reported.
 */

export const AMBIGUOUS = [
  // Every one of these is correct traditional Chinese in its own right, even
  // though it is also the simplified form of something else. Rewriting 皇后 as
  // 皇後 is worse than leaving 以后 for the reader to notice.
  '后', // 皇后, but also simplified 後
  '台', // 台北, but also simplified 臺
  '里', // 公里, but also simplified 裏
  '只', // 只有, but also simplified 隻
  '干', // 干支, but also simplified 乾 / 幹
  '面', // 面對, but also simplified 麵
  '表', // 表面, but also simplified 錶
  '系', // 系統, but also simplified 係 / 繫
  '制', // 制度, but also simplified 製
  '划', // 划船, but also simplified 劃
  '松', // 松樹, but also simplified 鬆
  '谷', // 山谷, but also simplified 穀
  '丑', // 丑時, but also simplified 醜
  '斗', // 北斗, but also simplified 鬥
  '几', // 茶几, but also simplified 幾
  '卜', // 占卜, but also simplified 蔔
  '云', // 子曰詩云, but also simplified 雲
  '姜', // a surname, but also simplified 薑
  '借', // 借用, but also simplified 藉
  '帘', // 酒帘, but also simplified 簾
  '卷', // 卷軸, but also simplified 捲
  '曲', // 歌曲, but also simplified 麯
  '舍', // 宿舍, but also simplified 捨
  '胡', // 胡人, but also simplified 鬍
  '折', // 折斷, but also simplified 摺
  '布', // 布匹, but also simplified 佈
  '于', // a surname, but also simplified 於
  '余', // 余曰, but also simplified 餘
  '沈', // a surname, but also simplified 瀋
  '朴', // a surname, but also simplified 樸
  '克', // 克服, but also simplified 剋
  '困', // 困難, but also simplified 睏
  '御', // 御用, but also simplified 禦
  '采', // 風采, but also simplified 採
  '志', // 志向, but also simplified 誌
  '咸', // 咸豐, but also simplified 鹹
  '术', // 白术 the herb, but also simplified 術
  '涌', // 洶涌, but also simplified 湧
  '秋', // 秋天, but also simplified 鞦
  '辟', // 復辟, but also simplified 闢
  '冲', // a variant in its own right, but also simplified 沖 / 衝
  '霉', // 發霉, but also simplified 黴
];

/** Simplified, then the traditional form, two characters at a time. */
const PAIRS =
  // 訁
  '计計订訂讣訃认認讥譏讨討让讓讪訕讫訖训訓议議讯訊记記讲講讳諱讴謳讶訝讷訥许許讹訛论論讼訟讽諷' +
  '设設访訪诀訣证證评評诅詛识識诈詐诉訴诊診诋詆词詞译譯诓誆试試诗詩诘詰诙詼诚誠诛誅话話诞誕' +
  '诠詮诡詭询詢诣詣该該详詳诧詫语語诫誡误誤诰誥诱誘诲誨诳誑说說诵誦请請诸諸诺諾读讀诽誹课課' +
  '诿諉谀諛谁誰调調谄諂谅諒谆諄谈談谊誼谋謀谍諜谎謊谏諫谐諧谑謔谒謁谓謂谕諭谗讒谘諮谙諳谚諺' +
  '谛諦谜謎谟謨谢謝谣謠谤謗谦謙谨謹谩謾谬謬谭譚谱譜谴譴谶讖誉譽' +
  // 釒
  '钉釘钊釗钓釣钙鈣钝鈍钞鈔钠鈉钢鋼钥鑰钦欽钧鈞钩鉤钮鈕钱錢钳鉗钻鑽铁鐵铃鈴铅鉛铆鉚铜銅' +
  '铝鋁铠鎧铡鍘铭銘铲鏟银銀铸鑄铺鋪链鏈销銷锁鎖锄鋤锅鍋锈鏽锋鋒锐銳错錯锚錨锡錫锣鑼锤錘锥錐' +
  '锦錦键鍵锯鋸锰錳锻鍛镀鍍镇鎮镊鑷镜鏡镑鎊镖鏢镰鐮镶鑲铂鉑针針' +
  // 糹
  '纠糾红紅纣紂约約级級纪紀纫紉纬緯纯純纱紗纲綱纳納纵縱纷紛纸紙纹紋纺紡纽紐线線练練组組' +
  '绅紳细細织織终終绊絆绍紹绎繹经經绑綁绒絨结結绕繞绘繪给給绚絢络絡绝絕绞絞统統绢絹绣繡继繼' +
  '绩績绪緒续續绮綺绰綽绳繩维維绵綿绶綬绷繃绸綢综綜绽綻绿綠缀綴缄緘缅緬缆纜缉緝缎緞缓緩缔締' +
  '缕縷编編缘緣缚縛缜縝缝縫缠纏缤繽缨纓缩縮缪繆缭繚缰韁缴繳' +
  // 貝
  '贝貝贞貞负負贡貢财財责責贤賢败敗账賬货貨质質贩販贪貪贫貧贯貫贮貯贰貳贱賤贴貼贵貴贷貸贸貿' +
  '费費贺賀贼賊贾賈贿賄赁賃赂賂资資赈賑赊賒赋賦赌賭赎贖赏賞赐賜赔賠赖賴赘贅赚賺赛賽赝贗' +
  '赠贈赡贍赢贏赣贛员員贬貶购購' +
  // 車
  '车車轧軋轨軌轩軒转轉轮輪软軟轰轟轴軸轻輕载載轿轎较較辄輒辅輔辆輛辈輩辉輝辐輻辑輯输輸辖轄' +
  '辗輾辙轍辘轆轼軾辕轅' +
  // 門
  '门門闪閃闭閉问問闯闖闲閒间間闷悶闸閘闹鬧闺閨闻聞闽閩阀閥阁閣阅閱阎閻阐闡阔闊阑闌阙闕关關联聯' +
  // 馬
  '马馬驮馱驯馴驰馳驱驅驳駁驴驢驶駛驹駒驻駐驼駝驾駕骂罵骄驕骆駱骇駭骋騁验驗骏駿骑騎骗騙骚騷' +
  '骤驟骡騾惊驚妈媽码碼蚂螞玛瑪吗嗎' +
  // 鳥 · 魚
  '鸟鳥鸠鳩鸡雞鸣鳴鸦鴉鸭鴨鸯鴦鸳鴛鸽鴿鹅鵝鹉鵡鹊鵲鹏鵬鹤鶴鹦鸚鹰鷹鸥鷗鸵鴕鹃鵑鸿鴻鹭鷺鸾鸞' +
  '鱼魚鲁魯鲍鮑鲜鮮鲤鯉鲨鯊鲸鯨鳃鰓鳍鰭鳞鱗鲈鱸鳄鱷鲫鯽鲷鯛鳖鱉' +
  // 見 · 頁 · 風 · 飠
  '见見观觀规規觅覓视視觉覺览覽亲親现現觐覲' +
  '页頁顶頂顷頃项項顺順顽頑顾顧顿頓颂頌预預领領颇頗颈頸颊頰颐頤频頻颓頹颖穎颗顆题題颜顏' +
  '额額颠顛颤顫颧顴类類颁頒' +
  '风風飒颯飓颶飘飄飙飆' +
  '饭飯饮飲饰飾饱飽饲飼饵餌饶饒饺餃饼餅饿餓馆館馈饋馒饅饷餉' +
  // 韋 · 龍 · 齊 · 東 · 專 · 義
  '韦韋违違围圍韩韓韧韌卫衛' +
  '龙龍垄壟拢攏笼籠聋聾咙嚨陇隴宠寵庞龐袭襲' +
  '齐齊剂劑济濟挤擠脐臍' +
  '东東冻凍陈陳栋棟拣揀' +
  '专專传傳砖磚' +
  '义義仪儀蚁蟻' +
  // Standalone, by rough frequency
  '个個们們这這来來过過时時会會对對应應种種样樣还還实實进進国國点點热熱爱愛学學写寫' +
  '无無书書长長飞飛产產业業务務严嚴与與为為乐樂习習乡鄉亚亞从從仅僅仓倉伟偉伤傷体體众眾优優' +
  '儿兒兰蘭兴興军軍农農净淨动動劳勞势勢医醫卖賣单單参參双雙变變号號叶葉响響启啟声聲备備' +
  '头頭夺奪奋奮妆妝娱娛婴嬰孙孫宁寧宝寶审審层層岁歲岛島币幣师師帮幫带帶帐帳广廣庆慶库庫归歸' +
  '录錄彻徹忆憶忧憂怀懷态態总總恋戀恳懇惧懼惨慘战戰户戶扑撲执執扩擴扫掃扬揚担擔拟擬拥擁择擇' +
  '挂掛挥揮损損换換据據敌敵数數断斷显顯晓曉机機权權杀殺条條构構枪槍柜櫃标標树樹桥橋检檢' +
  '楼樓欢歡汉漢汤湯沟溝浅淺测測浏瀏渐漸渔漁湿濕满滿滨濱滚滾灭滅灯燈灵靈烦煩烧燒营營犹猶状狀' +
  '独獨狮獅猪豬献獻环環疗療疯瘋痒癢皱皺盘盤睐睞矫矯硕碩确確碍礙礼禮祷禱离離秃禿积積称稱稳穩' +
  '穷窮窃竊竖豎笔筆笋筍筑築简簡箫簫篮籃紧緊罗羅罚罰罢罷羁羈翘翹耻恥聂聶职職肠腸肤膚肿腫' +
  '胀脹脑腦脓膿脸臉腊臘腻膩舰艦艰艱艳豔节節芦蘆苹蘋茎莖荐薦荡蕩药藥莱萊萝蘿蒋蔣蓝藍蔷薔' +
  '虏虜虑慮虾蝦蚀蝕蜡蠟蝇蠅蝉蟬补補袄襖装裝赶趕趋趨跃躍践踐踌躊蹑躡辞辭边邊达達迁遷运運连連' +
  '迟遲适適选選逊遜递遞逻邏遗遺邓鄧邮郵郑鄭邻鄰酝醞释釋队隊阶階阳陽阴陰陆陸险險隐隱难難雏雛' +
  '杂雜电電静靜卤滷麦麥齿齒龄齡龈齦龟龜别別却卻处處尔爾万萬' +
  // Added where translating real cards showed the gaps: 聖 and 凱 are all over
  // names, yet neither 圣 nor 凯 was here. The 兌 family came from 蛻變 typed as 蜕變, which nothing
  // caught — in a 譯名, where it would have been pinned into every prompt.
  '圣聖华華兽獸剑劍丽麗凤鳳凯凱髅髏触觸渊淵洁潔虚虛禅禪庙廟兑兌悦悅脱脫蜕蛻' +
  // The rest of the 简化字总表, read through once by hand. Taiwan's spelling
  // where there is more than one: 鑑 and 諡, not 鑒 and 謚. 祢 is missing on
  // purpose — it is the simplified 禰, and also how a god is addressed.
  '丢丟乱亂亘亙伫佇侣侶俣俁侠俠伥倀俩倆伦倫侧側侦偵伪偽伧傖伞傘偬傯伛傴债債倾傾偻僂佥僉侨僑侥僥偾僨侬儂亿億' +
  '侩儈俭儉傧儐俦儔侪儕偿償储儲俪儷傩儺傥儻俨儼兖兗内內两兩册冊幂冪凛凜删刪刭剄则則刹剎刚剛剥剝剐剮剀剴创創' +
  '剧劇刘劉刽劊刿劌劲勁勋勛劢勱励勵劝勸匀勻匦匭匮匱区區协協厍厙厌厭厉厲厣厴丛叢吴吳呐吶吕呂呙咼呗唄哑啞唤喚' +
  '丧喪乔喬哟喲呛嗆啬嗇呜嗚唢嗩哔嗶喽嘍呕嘔啧嘖尝嘗唛嘜哗嘩唠嘮啸嘯叽嘰哓嘵呒嘸嘘噓哒噠哝噥哕噦嗳噯哙噲喷噴' +
  '咛嚀吓嚇哜嚌噜嚕呖嚦喾嚳嘤嚶啭囀嗫囁嚣囂冁囅呓囈嘱囑囱囪囵圇园園圆圓图圖垧坰垭埡坚堅垩堊埚堝尧堯报報场場' +
  '碱鹼块塊茔塋垲塏埘塒坞塢尘塵堑塹垫墊墒墑坠墜堕墮坟墳垦墾压壓垒壘圹壙垆壚坜壢坝壩壮壯壶壺寿壽够夠梦夢夹夾' +
  '奂奐奥奧奁奩姗姍娄婁妇婦娅婭娲媧妫媯媪媼妪嫗妩嫵娴嫻娆嬈婵嬋娇嬌嫱嬙嫒嬡嬷嬤嫔嬪婶嬸娈孌孪孿宫宮寝寢宽寬' +
  '将將寻尋导導尴尷届屆屉屜屡屢屦屨属屬冈岡岘峴峡峽崃崍岗崗岽崠峥崢嵛崳岚嵐嵝嶁崭嶄岖嶇崂嶗峤嶠峄嶧嵘嶸屿嶼' +
  '岿巋峦巒巅巔巯巰卺巹帅帥帧幀帏幃帼幗帻幘帜幟帱幬厕廁厢廂厩廄厦廈厨廚厮廝庑廡废廢廪廩庐廬厅廳弑弒弪弳张張' +
  '弹彈弯彎彦彥径徑徕徠怅悵恼惱恽惲恻惻惬愜悫愨怆愴恺愷忾愾愠慍惭慚恸慟惯慣怄慪怂慫悭慳惫憊凭憑愦憒惮憚愤憤' +
  '悯憫怃憮宪憲怿懌怼懟懑懣恹懨惩懲懒懶悬懸慑懾戆戇戋戔戗戧戬戩戏戲抛拋挟挾扪捫抡掄挣掙摇搖擀搟抢搶掴摑掼摜' +
  '搂摟挚摯抠摳抟摶掺摻捞撈撑撐挠撓挢撟拨撥抚撫揿撳挞撻挝撾捡撿掳擄击擊挡擋摈擯拧擰搁擱掷擲撷擷擞擻撸擼摅攄' +
  '撵攆拦攔撄攖搀攙撺攛携攜摄攝攒攢挛攣摊攤搅攪揽攬叙敘敛斂毙斃斓斕斩斬晋晉昼晝晕暈晖暉畅暢暂暫晔曄昙曇暧曖' +
  '旷曠栅柵枭梟弃棄枨棖枣棗栈棧桠椏杨楊枫楓桢楨杩榪荣榮桤榿椠槧椁槨桨槳桩樁枞樅枢樞桦樺桡橈椭橢横橫柽檉档檔' +
  '桧檜樯檣槟檳柠檸槛檻榈櫚栉櫛椟櫝橼櫞栎櫟橱櫥槠櫧栌櫨枥櫪榇櫬栊櫳榉櫸樱櫻栏欄椤欏栾欒榄欖欧歐欤歟殁歿残殘' +
  '殇殤殚殫殓殮殡殯歼殲壳殼殴毆毵毿毡氈氇氌氢氫氩氬氲氳决決没沒况況汹洶浃浹泾涇凉涼泪淚渌淥沦淪涞淶涣渙减減' +
  '涡渦浑渾凑湊浈湞沩溈温溫沧滄涤滌荥滎沪滬滞滯渗滲浒滸沤漚涟漣渍漬涨漲浆漿颍潁泼潑潜潛润潤浔潯溃潰滗潷涠潿' +
  '涩澀浇澆涝澇涧澗渑澠泽澤泶澩浍澮浊濁浓濃涛濤滥濫潍濰溅濺泺濼滤濾滢瀅渎瀆渖瀋濒瀕泸瀘沥瀝潇瀟潆瀠泷瀧濑瀨' +
  '潋瀲澜瀾沣灃滠灄滩灘灏灝湾灣滦灤灾災乌烏烃烴炼煉炜煒烟煙茕煢焕煥炀煬荧熒炝熗炽熾烨燁烫燙焖燜灿燦烛燭烩燴' +
  '烬燼焘燾烁爍炉爐烂爛争爭爷爺牍牘牵牽荦犖犊犢牺犧狭狹狈狽狰猙狲猻狱獄奖獎狯獪猃獫狞獰猎獵犷獷獭獺猡玀珏玨' +
  '珐琺珲琿玮瑋琐瑣瑶瑤莹瑩琏璉玑璣瑷璦玺璽琼瓊珑瓏璎瓔瓒瓚瓯甌亩畝毕畢画畫畲畬畴疇叠疊痉痙疡瘍痪瘓瘗瘞疮瘡' +
  '疟瘧瘘瘺痨癆痫癇瘅癉疠癘疖癤癞癩癣癬瘿癭瘾癮瘫癱癫癲皑皚疱皰皲皸盗盜盏盞卢盧眦眥睁睜瞒瞞睑瞼瞩矚硖硤砗硨' +
  '砚硯砀碭碜磣碛磧矶磯硗磽础礎矿礦砺礪砾礫矾礬砻礱禄祿祸禍祯禎籼秈税稅秆稈禀稟稣穌穑穡秽穢窝窩窑窯窭窶窥窺' +
  '窜竄窍竅窦竇竞競笕筧笺箋筝箏箧篋笃篤筛篩筚篳箦簀篓簍箪簞篑簣筹籌箨籜籁籟笾籩簖籪箩籮粤粵糁糝粪糞粮糧粝糲' +
  '籴糴粜糶纡紆纥紇纨紈纾紓纰紕纭紜绂紱绁紲绀紺绋紼绐紿绌絀绗絎丝絲绡綃绠綆绨綈绥綏缍綞绻綣绾綰纶綸绺綹绫綾' +
  '绲緄缁緇绯緋缃緗缂緙缗緡缌緦缑緱缈緲缏緶缇緹萦縈缙縉缢縊缒縋绉縐缣縑缟縞缛縟县縣缡縭缧縲缦縵絷縶缥縹缫繅' +
  '缯繒缮繕缋繢缳繯缲繰缱繾缬纈纩纊缵纘钵缽罂罌罴羆芈羋羟羥耧耬聪聰耸聳聩聵聍聹肃肅胁脅脉脈胫脛睃脧肾腎脶腡' +
  '脚腳腽膃胶膠胆膽脍膾膑臏胪臚脔臠卧臥临臨举舉旧舊舱艙舣艤舻艫苄芐刍芻苎苧荆荊荚莢苋莧苌萇莴萵荭葒着著苇葦' +
  '荤葷莳蒔莅蒞苍蒼荪蓀盖蓋莲蓮苁蓯荜蓽蒌蔞葱蔥茑蔦荫蔭荨蕁蒇蕆荞蕎莸蕕荛蕘蒉蕢芜蕪萧蕭蓣蕷荟薈蓟薊芗薌莶薟' +
  '萨薩荠薺荩藎艺藝薮藪苈藶蔼藹蔺藺蕲蘄蕴蘊藓蘚蔹蘞茏蘢蓠蘺亏虧蛱蛺蚬蜆蜗蝸蛳螄萤螢蝼螻蛰蟄蝈蟈蛲蟯蛏蟶虿蠆' +
  '蛴蠐蝾蠑蛎蠣蛊蠱蛮蠻衮袞裤褲裢褳褛褸亵褻裣襝裆襠褴襤袜襪衬襯觇覘觋覡觎覦觊覬觏覯觑覷觌覿觞觴觯觶讧訌讦訐' +
  '诃訶诂詁讵詎诒詒诏詔诎詘咏詠诩詡诟詬诜詵诖詿诔誄诶誒诮誚诬誣谇誶诤諍诹諏诼諑谂諗谝諞诨諢谔諤谌諶谖諼誊謄' +
  '诌謅谧謐谡謖谥諡谪謫谲譎谮譖谯譙谵譫护護雠讎谰讕谠讜谳讞岂豈猫貓贳貰赀貲买買贶貺贻貽贲賁赅賅宾賓赇賕赉賚' +
  '赓賡赕賧赙賻赜賾贽贄赆贐赃贓赵趙趱趲迹跡跄蹌跸蹕蹒蹣踪蹤跷蹺趸躉跻躋踯躑跞躒踬躓蹰躕跹躚蹿躥躜躦躏躪躯軀' +
  '轫軔轭軛轸軫轵軹轺軺轲軻轶軼辂輅辁輇轾輊辎輜辋輞辍輟辊輥辇輦辏輳舆輿毂轂辚轔辔轡轹轢轳轤办辦辫辮辩辯迳逕' +
  '遥遙远遠辽遼迈邁迩邇逦邐郏郟郓鄆邹鄒邬鄔郧鄖郸鄲邺鄴郐鄶邝鄺郦酈酱醬酿釀衅釁酾釃酽釅钆釓钇釔钌釕钋釙钐釤' +
  '钏釧钒釩钎釬钗釵钍釷钕釹钯鈀钫鈁钭鈄钤鈐钣鈑钬鈥钛鈦钪鈧铌鈮铈鈰钶鈳钴鈷钹鈸铍鈹钰鈺钸鈽铀鈾钿鈿钾鉀钜鉅' +
  '铊鉈铉鉉铋鉍钲鉦钼鉬铰鉸铒鉺铬鉻铪鉿铳銃铨銓铢銖铫銚铑銠铷銣铱銥铟銦铵銨铥銩铕銪铯銫铐銬锑銻锉銼锒鋃锌鋅' +
  '钡鋇铤鋌铗鋏锊鋝锓鋟锔鋦锇鋨铖鋮锆鋯锂鋰铽鋱锞錁锖錆锩錈锕錒锟錕锱錙铮錚锛錛锬錟锭錠锢錮铼錸钔鍆锴鍇锷鍔' +
  '锸鍤锲鍥锹鍬锾鍰锶鍶锗鍺锺鍾镁鎂镉鎘钨鎢蓥鎣镏鎦铩鎩锼鎪镐鎬镒鎰镍鎳镓鎵镞鏃镟鏇镆鏌镙鏍镝鏑铿鏗锵鏘镗鏜' +
  '镘鏝镛鏞镂鏤錾鏨铧鏵镤鏷镪鏹铙鐃铴鐋镣鐐铹鐒镦鐓镡鐔镫鐙镨鐠镄鐨镌鐫镯鐲镭鐳铎鐸铛鐺镱鐿镬鑊镔鑌鉴鑑铄鑠' +
  '镳鑣镧鑭銮鑾凿鑿闩閂闫閆开開闶閌闳閎闰閏闵閔阂閡阃閫阆閬闾閭阊閶阉閹阏閼阍閽阈閾阌閿阒闃闱闈阕闋阗闐阖闔' +
  '阚闞闼闥陉陘阵陣陧隉陨隕际際随隨隶隸隽雋虽雖雾霧霁霽雳靂霭靄靓靚腼靦靥靨巩鞏鞑韃鞯韉韪韙韬韜韫韞韵韻顸頇' +
  '顼頊颀頎颃頏颌頜颉頡颏頦颔頷颚顎颛顓颡顙颟顢颢顥颦顰颅顱颞顳飑颮飕颼饨飩饪飪饫飫饬飭饴飴养養饽餑馁餒馄餛' +
  '饯餞馅餡饧餳饩餼馏餾馊餿馐饈馑饉馔饌飨饗餍饜馋饞驭馭冯馮驽駑驵駔骀駘驸駙驷駟骈駢骓騅骒騍骐騏骛騖骘騭骝騮' +
  '腾騰驺騶骟騸蓦驀骜驁骖驂骠驃骢驄骅驊骁驍骣驏驿驛骧驤骥驥骊驪髌髕髋髖鬓鬢阋鬩阄鬮魉魎魇魘鲂魴鱿魷鲐鮐鲋鮒' +
  '鲒鮚鲕鮞鲔鮪鲛鮫鲑鮭鲧鯀鲠鯁鲩鯇鲻鯔鲭鯖鲱鯡鲵鯢鲲鯤鲳鯧鲮鯪鲰鯫鲶鯰鲽鰈鳇鰉鳅鰍鳆鰒鲥鰣鳏鰥鳎鰨鳐鰩鲢鰱' +
  '鳓鰳鲦鰷鲣鰹鳗鰻鳔鰾鳕鱈鳟鱒鳝鱔鳜鱖鲟鱘鲎鱟鳢鱧鲚鱭鲡鱺凫鳧鸢鳶鸩鴆鸨鴇鸲鴝鸱鴟鸪鴣鸸鴯鸹鴰鸺鵂鹆鵒鹁鵓' +
  '鹈鵜鹄鵠鹌鵪鹎鵯鸫鶇鹑鶉鹕鶘鹗鶚鹜鶩莺鶯鹘鶻鹣鶼鹚鶿鹞鷂鹧鷓鸷鷙鹨鷚鸶鷥鹪鷦鹩鷯鹫鷲鹬鷸鸬鸕鹳鸛鹂鸝鹾鹺' +
  '硷鹼盐鹽麸麩麽麼黄黃黉黌黪黲黩黷黾黽鼋黿鼍鼉鼹鼴斋齋齑齏龀齔龅齙龇齜龃齟龆齠龊齪龉齬龋齲龌齷龚龔龛龕' +
  // More than one accepted spelling; this is the one Taiwan writes.
  '衔銜叹嘆啮嚙埙塤墙牆袅裊痈癰强強弥彌檩檁钺鉞殒殞捣搗掸撣胧朧栀梔橹櫓棂欞毁毀泻瀉瘪癟猕獼兹茲监監馍饃绦絛' +
  '钽鉭铣銑陕陝骞騫鳌鰲鹇鷳';

function pairsOf(pairs: string): Map<string, string> {
  const map = new Map<string, string>();
  const ambiguous = new Set(AMBIGUOUS);
  for (let i = 0; i + 1 < pairs.length; i += 2) {
    const simplified = pairs[i];
    if (!ambiguous.has(simplified) && !map.has(simplified)) map.set(simplified, pairs[i + 1]);
  }
  return map;
}

/** Built once: every simplified character mapped to what it should have been. */
export const TRADITIONAL_FOR: ReadonlyMap<string, string> = pairsOf(PAIRS);

/**
 * Simplified nearly every time, and once in a while meant.
 *
 * Each of these is also an old character in its own right, and a card with a
 * taste for the arcane will write 气 or 极 on purpose. Converted, since a slip is
 * far likelier, but never without saying so — and not at all in a name, which is
 * where somebody would mean it. 杰, 栖, 庄, 夸 and 丰 are missing because names use
 * them all the time.
 */
export const ARCHAIC: ReadonlyMap<string, string> = pairsOf(
  '价價坏壞怜憐忏懺扰擾极極气氣泞濘异異网網虫蟲听聽厂廠蚕蠶愿願肮骯胜勝茧繭篱籬岭嶺吨噸虮蟣踊踴党黨',
);

/**
 * Words that are right as they stand, though a character in them is on the list.
 */
export const CORRECT_WORDS = [
  '拮据', // 據 is another word
  '万俟', // a surname
  '胜肽', // peptide, in Taiwan
  '党項', '党项', // a people
  '叶韻', '叶音', // to rhyme
  '筑波', '筑紫', // places in Japan
  '洪适', '南宮适', // names
];

interface Reading {
  to: string;
  /** Any of these immediately before it. */
  before?: string;
  /** Any of these immediately after it. */
  after?: string;
}

/**
 * One simplified character that was two or three traditional ones.
 *
 * The first reading whose neighbour matches wins, and the last one has no
 * condition. The neighbours are listed in both scripts because the text around
 * a slip is usually traditional already. However often it is right, it is still
 * a guess, so every one of them is reported.
 */
export const BY_NEIGHBOUR: Readonly<Record<string, readonly Reading[]>> = {
  发: [
    { to: '發', after: '现現展生明射表布动動育挥揮达達觉覺' },
    { to: '髮', before: '头頭长長短金银銀黑白红紅棕褐秀卷捲鬈理毛束染剪蓝藍紫粉灰' },
    { to: '髮', after: '型丝絲梢尾际際色夹夾髻簪廊辫辮饰飾带帶' },
    { to: '發' },
  ],
  复: [
    { to: '覆', before: '反答' },
    { to: '複', before: '重繁' },
    { to: '複', after: '杂雜数數制製合' },
    { to: '復' },
  ],
  历: [{ to: '曆', before: '日月农農阳陽阴陰公西' }, { to: '曆', after: '法' }, { to: '歷' }],
  汇: [{ to: '彙', before: '词詞字语語' }, { to: '彙', after: '整编編总總' }, { to: '匯' }],
  签: [{ to: '籤', before: '标標书書抽牙竹求' }, { to: '簽' }],
  尽: [{ to: '儘', after: '管量快早速可' }, { to: '盡' }],
  当: [{ to: '噹', before: '叮' }, { to: '噹', after: '啷' }, { to: '當' }],
  团: [{ to: '糰', before: '饭飯汤湯' }, { to: '團' }],
  坛: [{ to: '罈', before: '酒醋' }, { to: '罈', after: '子' }, { to: '壇' }],
  纤: [{ to: '縴', after: '夫绳繩' }, { to: '纖' }],
  须: [{ to: '鬚', before: '胡鬍触觸龙龍' }, { to: '須' }],
  饥: [{ to: '饑', after: '荒馑饉' }, { to: '飢' }],
  赞: [{ to: '贊', after: '助成同' }, { to: '讚' }],
  摆: [{ to: '襬', before: '裙下衣' }, { to: '擺' }],
  苏: [{ to: '甦', after: '醒' }, { to: '甦', before: '复復' }, { to: '蘇' }],
  获: [{ to: '穫', before: '收' }, { to: '獲' }],
  钟: [{ to: '鍾', after: '爱愛情意馗' }, { to: '鐘' }],
  恶: [{ to: '噁', after: '心' }, { to: '惡' }],
  脏: [{ to: '臟', before: '心内內肝肾腎脾肺五' }, { to: '臟', after: '器腑' }, { to: '髒' }],
  仑: [{ to: '侖', before: '加' }, { to: '崙' }],
};
