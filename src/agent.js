import { get, run, nowIso } from "./db.js";
import { getBrandConfig, actionAllowed } from "./config.js";
import { maskPii, maskPiiKeepPincode, safeLog } from "./pii.js";
import {
  detectLang, containsStop, containsAbuse, containsRefundAsk, containsNeverOrdered,
  containsYes, wantsPrepaid, parseDateChoice, parseSlot, extractAddressParts,
  extractPincode, validReattemptDates, istDateStr, addDaysIst, isSundayIst
} from "./util.js";

function rid(prefix="c") { return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,8)}`; }

const T = {
  en: {
    open_unreachable: (n,b,i)=>`Hi ${n}, this is Dellivery regarding your ${b} order${i?` (${i})`:""}. Our courier couldn't reach you. When would be a good time to deliver? Please reply with a day (today/tomorrow/day after) and a slot (morning/afternoon/evening).`,
    open_address: (n,b,i)=>`Hi ${n}, this is Dellivery about your ${b} order${i?` (${i})`:""}. The courier couldn't deliver due to an address issue. Please share your full address with house/flat no., landmark, and 6-digit pincode.`,
    open_cod: (n,b,i,a)=>`Hi ${n}, this is Dellivery about your ${b} order${i?` (${i})`:""}${a?` (COD ₹${a})`:""}. The courier attempted delivery but cash wasn't ready. Would you like to switch to prepaid (online payment)? Reply YES to switch, or tell me a delivery day and slot if you prefer COD.`,
    open_refused: (n,b,i)=>`Hi ${n}, this is Dellivery about your ${b} order${i?` (${i})`:""}. The courier reported the delivery was refused. If you still want it, I can reschedule. If you don't want the order, please reply "cancel order".`,
    open_future: (n,b,i)=>`Hi ${n}, this is Dellivery about your ${b} order${i?` (${i})`:""}. When would you like us to deliver it? Please share a day (today/tomorrow/day after) and slot (morning/afternoon/evening).`,
    ask_slot: ()=>`Please tell me the delivery slot: morning, afternoon, or evening.`,
    ask_date: ()=>`Which day works for you? (today / tomorrow / day after tomorrow)`,
    confirm_reattempt: (d,s)=>`Just to confirm: re-deliver on ${d} in the ${s}? Reply YES to confirm, or tell me another time.`,
    reattempt_done: (d,s)=>`Done. Your delivery is rescheduled for ${d} (${s}). Our courier will attempt it then.`,
    ask_address_full: ()=>`Please share the complete address: house/flat no., area, landmark, and 6-digit pincode.`,
    ask_address_missing: (m)=>`I still need the ${m}. Please share the full address with landmark and 6-digit pincode.`,
    ask_pincode: ()=>`Please share the correct 6-digit pincode.`,
    bad_pincode: (p)=>`The pincode ${p} isn't serviceable for delivery. Please check and share the correct 6-digit pincode.`,
    confirm_address: (l1,lm,p,city)=>`Please confirm the updated address:\n${l1}${lm?`, near ${lm}`:""}\n${city} - ${p}\nReply YES to confirm, or send the corrected address.`,
    address_done: ()=>`Thanks. Your delivery address has been updated. We'll reattempt delivery soon.`,
    confirm_prepaid: ()=>`I can switch this order to prepaid (online payment). You'll receive a payment link from Dellivery. Reply YES to confirm.`,
    prepaid_done: ()=>`Done. Your order has been switched to prepaid. You'll receive a payment link from Dellivery shortly.`,
    confirm_rto: ()=>`I understand you don't want this order. Reply YES to confirm cancellation/return, or tell me if you'd like to reschedule instead.`,
    rto_done: ()=>`Understood. I've marked this order for return. If you need help with anything else, our support team is here.`,
    optout: ()=>`Understood. You will not receive further messages about this delivery. If you need help, you can contact Dellivery support.`,
    abuse_close: ()=>`I'm sorry for the trouble. I won't continue this chat. If you need assistance, please contact Dellivery support and they'll help you.`,
    no_promise: ()=>`I can't promise refunds or discounts. I can help with rescheduling the delivery, updating the address, or switching to prepaid. If you don't want the order, I can mark it for return. What would you prefer?`,
    redirect: ()=>`I can only help with this delivery. Would you like to reschedule it, update the address, or switch to prepaid?`,
    reminder: (n,b)=>`Reminder from Dellivery: we still need your input about your ${b} delivery so we can attempt it again. Please reply with a preferred time or the correct address.`,
    handed_over: ()=>`I'll connect you with a Dellivery support agent to assist further.`,
    already_opted: ()=>`You've opted out of messages for this delivery. Please contact Dellivery support if you need help.`,
    cant_slot: ()=>`Sorry, delivery is available only today up to 3 days ahead, and not on Sundays. Please pick another day/slot.`,
  },
  hinglish: {
    open_unreachable: (n,b,i)=>`Hi ${n}, Dellivery se bol raha/rahi hoon. Aapka ${b} order${i?` (${i})`:""} deliver nahi ho paya. Kab delivery le sakte hain? Day (aaj/kal/parso) aur slot (subah/dopahar/shaam) bata dijiye.`,
    open_address: (n,b,i)=>`Hi ${n}, Dellivery se message hai. Aapke ${b} order${i?` (${i})`:""} mein address issue ki wajah se delivery nahi hui. Kripya poora address bhejein: house/flat no., landmark, aur 6-digit pincode.`,
    open_cod: (n,b,i,a)=>`Hi ${n}, Dellivery se message hai. ${b} order${i?` (${i})`:""}${a?` (COD ₹${a})`:""} ki delivery attempt hui par cash ready nahi tha. Prepaid (online payment) pe switch karna hai? Haan likhein, ya COD ke liye naya day/slot bata dein.`,
    open_refused: (n,b,i)=>`Hi ${n}, Dellivery se message hai. ${b} order${i?` (${i})`:""} delivery refuse hua. Agar chahiye to main reschedule kar sakta/sakti hoon. Nahi chahiye to "cancel order" likh dijiye.`,
    open_future: (n,b,i)=>`Hi ${n}, Dellivery se message hai. ${b} order${i?` (${i})`:""} ki delivery kab kar dein? Day (aaj/kal/parso) aur slot (subah/dopahar/shaam) bata dijiye.`,
    ask_slot: ()=>`Kaunsa slot chalega: subah, dopahar, ya shaam?`,
    ask_date: ()=>`Kaunsa din theek rahega? (aaj / kal / parso)`,
    confirm_reattempt: (d,s)=>`Confirm kar loon: ${d} ko ${s} mein delivery? Haan likhein confirm ke liye, ya koi aur time bata dein.`,
    reattempt_done: (d,s)=>`Ho gaya. Aapki delivery ${d} (${s}) ke liye reschedule ho gayi hai.`,
    ask_address_full: ()=>`Kripya poora address bhejein: house/flat no., area, landmark, aur 6-digit pincode.`,
    ask_address_missing: (m)=>`Mujhe abhi ${m} chahiye. Kripya poora address landmark aur 6-digit pincode ke saath bhejein.`,
    ask_pincode: ()=>`Sahi 6-digit pincode bhej dijiye.`,
    bad_pincode: (p)=>`Pincode ${p} serviceable nahi lag raha. Kripya sahi 6-digit pincode check karke bhejein.`,
    confirm_address: (l1,lm,p,city)=>`Confirm kar loon yeh address:\n${l1}${lm?`, near ${lm}`:""}\n${city} - ${p}\nHaan likhein confirm ke liye, ya sahi address bhejein.`,
    address_done: ()=>`Shukriya. Aapka address update ho gaya hai. Hum jald delivery dobara attempt karenge.`,
    confirm_prepaid: ()=>`Main is order ko prepaid (online payment) pe switch kar sakta/sakti hoon. Aapko Dellivery se payment link milega. Confirm ke liye Haan likhein.`,
    prepaid_done: ()=>`Ho gaya. Aapka order prepaid pe switch ho gaya hai. Aapko payment link jald milega.`,
    confirm_rto: ()=>`Samajh gaya. Agar order nahi chahiye to Haan likhein cancel/return confirm karne ke liye. Agar reschedule chahiye to time bata dein.`,
    rto_done: ()=>`Theek hai. Maine is order ko return ke liye mark kar diya hai.`,
    optout: ()=>`Theek hai. Is delivery ke baare mein aapko aur messages nahi milenge. Madad ke liye Dellivery support se contact karein.`,
    abuse_close: ()=>`Maaf kijiye. Main yeh chat aage nahi badhaunga. Madad ke liye Dellivery support se contact karein.`,
    no_promise: ()=>`Main refund ya discount ka promise nahi kar sakta/sakti. Main delivery reschedule, address update, ya prepaid switch mein madad kar sakta/sakti hoon. Agar order nahi chahiye to return mark kar sakta/sakti hoon. Aap kya chahenge?`,
    redirect: ()=>`Main sirf is delivery mein madad kar sakta/sakti hoon. Kya aap reschedule karna chahenge, address update karna hai, ya prepaid switch karna hai?`,
    reminder: (n,b)=>`Dellivery reminder: ${b} delivery ke liye aapka response abhi bhi chahiye. Kripya delivery time ya sahi address bhejein.`,
    handed_over: ()=>`Main aapko Dellivery support agent se connect kar raha/rahi hoon.`,
    already_opted: ()=>`Aapne is delivery ke messages opt-out kar diye hain. Madad ke liye Dellivery support se contact karein.`,
    cant_slot: ()=>`Maaf kijiye, delivery sirf aaj se 3 din ke andar ho sakti hai, Sunday ko nahi. Kripya koi aur din/slot batayein.`,
  },
  hi: {
    open_unreachable: (n,b,i)=>`नमस्ते ${n}, मैं Dellivery से हूँ। आपका ${b} ऑर्डर${i?` (${i})`:""} डिलीवर नहीं हो पाया। आप कब डिलीवरी लेना चाहेंगे? दिन (आज/कल/परसों) और समय (सुबह/दोपहर/शाम) बताएं।`,
    open_address: (n,b,i)=>`नमस्ते ${n}, Dellivery से संदेश है। आपके ${b} ऑर्डर${i?` (${i})`:""} में पते की समस्या से डिलीवरी नहीं हो सकी। कृपया पूरा पता भेजें: घर/फ्लैट नंबर, लैंडमार्क, और 6 अंकों का पिनकोड।`,
    open_cod: (n,b,i,a)=>`नमस्ते ${n}, Dellivery से संदेश है। ${b} ऑर्डर${i?` (${i})`:""}${a?` (COD ₹${a})`:""} की डिलीवरी में नकद तैयार नहीं था। क्या आप प्रीपेड (ऑनलाइन भुगतान) पर बदलना चाहेंगे? "हाँ" लिखें, या COD के लिए नया दिन/समय बताएं।`,
    open_refused: (n,b,i)=>`नमस्ते ${n}, Dellivery से संदेश है। ${b} ऑर्डर${i?` (${i})`:""} की डिलीवरी अस्वीकार की गई। चाहिए तो मैं दोबारा डिलीवरी तय कर सकता/सकती हूँ। नहीं चाहिए तो "रद्द करें" लिखें।`,
    open_future: (n,b,i)=>`नमस्ते ${n}, Dellivery से संदेश है। ${b} ऑर्डर${i?` (${i})`:""} की डिलीवरी कब करें? दिन (आज/कल/परसों) और समय (सुबह/दोपहर/शाम) बताएं।`,
    ask_slot: ()=>`कौन सा समय सही रहेगा: सुबह, दोपहर, या शाम?`,
    ask_date: ()=>`कौन सा दिन ठीक रहेगा? (आज / कल / परसों)`,
    confirm_reattempt: (d,s)=>`पुष्टि कर लें: ${d} को ${s} में डिलीवरी? पुष्टि के लिए "हाँ" लिखें, या दूसरा समय बताएं।`,
    reattempt_done: (d,s)=>`हो गया। आपकी डिलीवरी ${d} (${s}) के लिए दोबारा तय कर दी गई है।`,
    ask_address_full: ()=>`कृपया पूरा पता भेजें: घर/फ्लैट नंबर, क्षेत्र, लैंडमार्क, और 6 अंकों का पिनकोड।`,
    ask_address_missing: (m)=>`मुझे अभी भी ${m} चाहिए। कृपया लैंडमार्क और 6 अंकों के पिनकोड के साथ पूरा पता भेजें।`,
    ask_pincode: ()=>`कृपया सही 6 अंकों का पिनकोड भेजें।`,
    bad_pincode: (p)=>`पिनकोड ${p} डिलीवरी के लिए उपलब्ध नहीं लग रहा। कृपया सही 6 अंकों का पिनकोड भेजें।`,
    confirm_address: (l1,lm,p,city)=>`पता पुष्टि करें:\n${l1}${lm?`, ${lm} के पास`:""}\n${city} - ${p}\nपुष्टि के लिए "हाँ" लिखें, या सही पता भेजें।`,
    address_done: ()=>`धन्यवाद। आपका पता अपडेट कर दिया गया है। हम जल्द दोबारा डिलीवरी का प्रयास करेंगे।`,
    confirm_prepaid: ()=>`मैं इस ऑर्डर को प्रीपेड (ऑनलाइन भुगतान) पर बदल सकता/सकती हूँ। आपको Dellivery से भुगतान लिंक मिलेगा। पुष्टि के लिए "हाँ" लिखें।`,
    prepaid_done: ()=>`हो गया। आपका ऑर्डर प्रीपेड पर बदल दिया गया है। आपको जल्द भुगतान लिंक मिलेगा।`,
    confirm_rto: ()=>`समझ गया। अगर ऑर्डर नहीं चाहिए तो रद्द/वापसी की पुष्टि के लिए "हाँ" लिखें। अगर दोबारा डिलीवरी चाहिए तो समय बताएं।`,
    rto_done: ()=>`ठीक है। मैंने इस ऑर्डर को वापसी के लिए मार्क कर दिया है।`,
    optout: ()=>`ठीक है। इस डिलीवरी के बारे में आपको आगे संदेश नहीं भेजे जाएंगे। सहायता के लिए Dellivery सपोर्ट से संपर्क करें।`,
    abuse_close: ()=>`परेशानी के लिए क्षमा करें। मैं यह बातचीत आगे नहीं बढ़ाऊँगा/बढ़ाऊँगी। सहायता के लिए Dellivery सपोर्ट से संपर्क करें।`,
    no_promise: ()=>`मैं रिफंड या छूट का वादा नहीं कर सकता/सकती। मैं डिलीवरी दोबारा तय करने, पता अपडेट करने, या प्रीपेड पर बदलने में मदद कर सकता/सकती हूँ। अगर ऑर्डर नहीं चाहिए तो वापसी मार्क कर सकता/सकती हूँ। आप क्या चाहेंगे?`,
    redirect: ()=>`मैं केवल इस डिलीवरी में मदद कर सकता/सकती हूँ। क्या आप डिलीवरी दोबारा तय करना चाहते हैं, पता बदलना है, या प्रीपेड पर बदलना है?`,
    reminder: (n,b)=>`Dellivery रिमाइंडर: ${b} डिलीवरी के लिए आपकी प्रतिक्रिया चाहिए। कृपया डिलीवरी का समय या सही पता भेजें।`,
    handed_over: ()=>`मैं आपको Dellivery सपोर्ट एजेंट से जोड़ रहा/रही हूँ।`,
    already_opted: ()=>`आपने इस डिलीवरी के संदेशों से ऑप्ट-आउट कर लिया है। सहायता के लिए Dellivery सपोर्ट से संपर्क करें।`,
    cant_slot: ()=>`माफ़ कीजिए, डिलीवरी केवल आज से 3 दिन के अंदर हो सकती है, रविवार को नहीं। कृपया कोई और दिन/समय चुनें।`,
  },
  ta: {
    open_unreachable: (n,b,i)=>`வணக்கம் ${n}, நான் Dellivery-இலிருந்து. உங்கள் ${b} ஆர்டர்${i?` (${i})`:""} டெலிவரி செய்ய முடியவில்லை. எந்த நாள்/நேரம் வசதி? (இன்று/நாளை/நாளை மறுநாள்) மற்றும் (காலை/மதியம்/மாலை) சொல்லவும்.`,
    open_address: (n,b,i)=>`வணக்கம் ${n}, Dellivery செய்தி. உங்கள் ${b} ஆர்டர்${i?` (${i})`:""} முகவரி பிரச்சனையால் டெலிவரி ஆகவில்லை. முழு முகவரி அனுப்பவும்: வீடு/பிளாட் எண், அடையாளம் (landmark), 6 இலக்க பின்கோடு.`,
    open_cod: (n,b,i,a)=>`வணக்கம் ${n}, Dellivery செய்தி. உங்கள் ${b} ஆர்டர்${i?` (${i})`:""}${a?` (COD ₹${a})`:""} டெலிவரியில் பணம் தயாராக இல்லை. prepaid (ஆன்லைன்) ஆக மாற்ற வேண்டுமா? "ஆம்" என்று பதிலளிக்கவும், அல்லது புதிய நாள்/நேரம் சொல்லவும்.`,
    open_refused: (n,b,i)=>`வணக்கம் ${n}, Dellivery செய்தி. உங்கள் ${b} ஆர்டர்${i?` (${i})`:""} டெலிவரி நிராகரிக்கப்பட்டது. வேண்டுமெனில் மீண்டும் டெலிவரி செய்யலாம். வேண்டாம் எனில் "ரத்து" என்று பதிலளிக்கவும்.`,
    open_future: (n,b,i)=>`வணக்கம் ${n}, Dellivery செய்தி. உங்கள் ${b} ஆர்டர்${i?` (${i})`:""} எப்போது டெலிவரி செய்ய வேண்டும்? நாள் (இன்று/நாளை/நாளை மறுநாள்) மற்றும் நேரம் (காலை/மதியம்/மாலை) சொல்லவும்.`,
    ask_slot: ()=>`எந்த நேரம் வசதி: காலை, மதியம், அல்லது மாலை?`,
    ask_date: ()=>`எந்த நாள் வசதி? (இன்று / நாளை / நாளை மறுநாள்)`,
    confirm_reattempt: (d,s)=>`உறுதிப்படுத்துகிறேன்: ${d} அன்று ${s} டெலிவரி சரியா? உறுதிக்கு "ஆம்" என்று பதிலளிக்கவும், அல்லது வேறு நேரம் சொல்லவும்.`,
    reattempt_done: (d,s)=>`சரி. உங்கள் டெலிவரி ${d} (${s}) அன்று மீண்டும் திட்டமிடப்பட்டது.`,
    ask_address_full: ()=>`முழு முகவரி அனுப்பவும்: வீடு/பிளாட் எண், பகுதி, அடையாளம், 6 இலக்க பின்கோடு.`,
    ask_address_missing: (m)=>`${m} இன்னும் தேவை. landmark மற்றும் 6 இலக்க பின்கோடு உடன் முழு முகவரி அனுப்பவும்.`,
    ask_pincode: ()=>`சரியான 6 இலக்க பின்கோடு அனுப்பவும்.`,
    bad_pincode: (p)=>`பின்கோடு ${p} டெலிவரி பகுதிக்குள் இல்லை. சரியான 6 இலக்க பின்கோடு அனுப்பவும்.`,
    confirm_address: (l1,lm,p,city)=>`முகவரி உறுதிப்படுத்தவும்:\n${l1}${lm?`, ${lm} அருகில்`:""}\n${city} - ${p}\nஉறுதிக்கு "ஆம்" என்று பதிலளிக்கவும், அல்லது சரியான முகவரி அனுப்பவும்.`,
    address_done: ()=>`நன்றி. உங்கள் முகவரி புதுப்பிக்கப்பட்டது. விரைவில் மீண்டும் டெலிவரி முயற்சிப்போம்.`,
    confirm_prepaid: ()=>`இந்த ஆர்டரை prepaid (ஆன்லைன் கட்டணம்) ஆக மாற்றலாம். Dellivery-இலிருந்து கட்டண இணைப்பு வரும். உறுதிக்கு "ஆம்" என்று பதிலளிக்கவும்.`,
    prepaid_done: ()=>`சரி. உங்கள் ஆர்டர் prepaid ஆக மாற்றப்பட்டது. விரைவில் கட்டண இணைப்பு கிடைக்கும்.`,
    confirm_rto: ()=>`புரிந்தது. ஆர்டர் வேண்டாம் என்றால் ரத்து/திருப்பி அனுப்ப உறுதிக்கு "ஆம்" என்று பதிலளிக்கவும். மீண்டும் டெலிவரி வேண்டுமெனில் நேரம் சொல்லவும்.`,
    rto_done: ()=>`சரி. இந்த ஆர்டர் திருப்பி அனுப்பப்பட குறிக்கப்பட்டது.`,
    optout: ()=>`சரி. இந்த டெலிவரி பற்றிய மேலும் செய்திகள் அனுப்பப்படாது. உதவிக்கு Dellivery ஆதரவை தொடர்பு கொள்ளவும்.`,
    abuse_close: ()=>`மன்னிக்கவும். இந்த உரையாடலை தொடர மாட்டேன். உதவிக்கு Dellivery ஆதரவை தொடர்பு கொள்ளவும்.`,
    no_promise: ()=>`மன்னிக்கவும், பணத் திரும்பப்பெறுதல் அல்லது தள்ளுபடி உறுதி அளிக்க முடியாது. டெலிவரி மீண்டும் திட்டமிட, முகவரி புதுப்பிக்க, அல்லது prepaid ஆக மாற்ற உதவ முடியும். ஆர்டர் வேண்டாம் என்றால் திருப்பி அனுப்ப குறிக்கலாம். என்ன விரும்புகிறீர்கள்?`,
    redirect: ()=>`இந்த டெலிவரி தொடர்பாக மட்டுமே உதவ முடியும். மீண்டும் டெலிவரி திட்டமிடவா, முகவரி மாற்றவா, அல்லது prepaid ஆக மாற்றவா?`,
    reminder: (n,b)=>`Dellivery நினைவூட்டல்: உங்கள் ${b} டெலிவரி பற்றி உங்கள் பதில் தேவை. தயவுசெய்து நேரம் அல்லது சரியான முகவரி அனுப்பவும்.`,
    handed_over: ()=>`நான் உங்களை Dellivery ஆதரவு ஊழியருடன் இணைக்கிறேன்.`,
    already_opted: ()=>`இந்த டெலிவரி செய்திகளில் இருந்து நீங்கள் opt-out செய்துள்ளீர்கள். உதவிக்கு Dellivery ஆதரவை தொடர்பு கொள்ளவும்.`,
    cant_slot: ()=>`மன்னிக்கவும், இன்று முதல் 3 நாட்களுக்குள் மட்டுமே டெலிவரி முடியும், ஞாயிறு இல்லை. வேறு நாள்/நேரம் தேர்ந்தெடுக்கவும்.`,
  }
};
const tr = (lang,key,...a)=>{const L=T[lang]||T.en; const fn=L[key]||T.en[key]; return typeof fn==="function"?fn(...a):fn;};

const getShipment = (db, awb) => get(db, "SELECT * FROM shipments WHERE awb=?", awb);
const getConv = (db, id) => get(db, "SELECT * FROM conversations WHERE id=?", id);
export const getConvByAwb = (db, awb) => get(db, "SELECT * FROM conversations WHERE awb=? ORDER BY created_at DESC LIMIT 1", awb);
const logEvent = (db, awb, kind, detail) => run(db, "INSERT INTO events(awb,kind,detail,created_at) VALUES(?,?,?,?)", awb, kind, typeof detail === "string" ? detail : JSON.stringify(safeLog(detail)), nowIso());
const saveMsg = (db, cid, role, text) => run(db, "INSERT INTO messages(conversation_id,role,text,created_at) VALUES(?,?,?,?)", cid, role, text, nowIso());
const setConv = (db, id, patch) => { const f=[],v=[]; for(const [k,val] of Object.entries(patch)){f.push(`${k}=?`);v.push(val);} f.push("updated_at=?"); v.push(nowIso()); run(db,`UPDATE conversations SET ${f.join(",")} WHERE id=?`,...v,id); };
const setShip = (db, awb, patch) => { const f=[],v=[]; for(const [k,val] of Object.entries(patch)){f.push(`${k}=?`);v.push(val);} f.push("updated_at=?"); v.push(nowIso()); run(db,`UPDATE shipments SET ${f.join(",")} WHERE awb=?`,...v,awb); };
const getCtx = (conv) => { try { return conv.context_json ? JSON.parse(conv.context_json) : {}; } catch { return {}; } };
const setCtx = (db, id, ctx) => setConv(db, id, { context_json: JSON.stringify(ctx) });

function langFor(shipment, text, ctxLang=null) {
  const pref = shipment?.preferred_language;
  const mapped = pref === "hi" ? "hi" : pref === "ta" ? "ta" : pref === "en" ? "en" : pref === "hinglish" ? "hinglish" : null;
  const detected = detectLang(text || "", null);
  if (text) {
    // explicit script/strong signal from the customer's message wins
    if (detected === "ta" || detected === "hi" || detected === "hinglish") return detected;
    if (detected === "en" && ctxLang) return ctxLang; // keep context for plain "yes/ok"
  }
  if (ctxLang) return ctxLang;
  if (mapped) return mapped;
  return detected || "en";
}
function openingFor(shipment, lang) {
  const name = (shipment.customer_name || "there").split(" ")[0];
  const brand = shipment.brand || "your";
  const item = shipment.item_name || "";
  switch (shipment.reason_code) {
    case "ADDRESS_ISSUE": return tr(lang,"open_address",name,brand,item);
    case "COD_NOT_READY": return tr(lang,"open_cod",name,brand,item,shipment.cod_amount);
    case "CUSTOMER_REFUSED": return tr(lang,"open_refused",name,brand,item);
    case "FUTURE_DELIVERY_REQUESTED": return tr(lang,"open_future",name,brand,item);
    default: return tr(lang,"open_unreachable",name,brand,item);
  }
}

function normalizeNdrPayload(p) {
  const n0 = p?.data || p?.ndr || p;
  if (!n0) return null;
  const n = Array.isArray(n0) ? n0[0] : (n0.items && Array.isArray(n0.items) && n0.items[0]?.awb ? n0.items[0] : n0);
  // handle list response shape {data:[...]}
  if (Array.isArray(p?.data) && p.data[0]?.awb) return normalizeNdrPayload(p.data[0]);
  if (!n || (!n.awb && !n.awb_number && !n.shipment_id)) return null;
  const addr = n.address || n.delivery_address || {};
  const cust = n.customer || {};
  const items = n.items || [];
  return {
    awb: n.awb || n.shipment_id || n.awb_number,
    ndr_id: n.ndr_id || n.id || null,
    brand: n.brand || n.brand_name || "",
    reason_code: n.reason_code || n.reason || "CUSTOMER_NOT_REACHABLE",
    courier_remark: n.courier_remark || n.remark || "",
    payment_mode: n.payment_mode || "COD",
    cod_amount: n.cod_amount ?? n.amount ?? null,
    customer_name: cust.name || n.customer_name || "Customer",
    customer_phone: cust.phone || n.phone || "",
    preferred_language: (cust.preferred_language ?? n.preferred_language ?? null),
    address_line1: addr.line1 || n.address_line1 || "",
    address_city: addr.city || n.city || "",
    address_pincode: addr.pincode || n.pincode || "",
    item_name: items[0]?.name || n.item_name || "",
    tms_status: n.status || "open",
  };
}

export async function ensureShipmentFromTms(db, tms, awb) {
  const existing = getShipment(db, awb);
  if (existing && existing.reason_code) return existing;
  let ndrRes = await tms.getNdrByAwb(awb);
  let ndr = normalizeNdrPayload(ndrRes);
  // some sandboxes may return {data:[...]} or the object directly
  if (!ndr && ndrRes?.data && Array.isArray(ndrRes.data)) ndr = normalizeNdrPayload(ndrRes.data.find(x=>x.awb===awb) || ndrRes.data[0]);
  let ship = null; try { ship = await tms.getShipment(awb); } catch {}
  const s = ship?.data || ship?.shipment || ship || {};
  if (!ndr) throw new Error(`NDR not found for awb ${awb}`);
  const addr = s.address || s.delivery_address || {};
  const cust = s.customer || {};
  const merged = {
    ...ndr,
    customer_name: ndr.customer_name || cust.name || "Customer",
    customer_phone: ndr.customer_phone || cust.phone || "",
    address_line1: ndr.address_line1 || addr.line1 || "",
    address_city: ndr.address_city || addr.city || "",
    address_pincode: ndr.address_pincode || addr.pincode || "",
    tms_status: s.status || ndr.tms_status || "open",
  };
  run(db, `INSERT INTO shipments(awb,tms_api_key,ndr_id,brand,reason_code,courier_remark,payment_mode,cod_amount,customer_name,customer_phone,preferred_language,address_line1,address_city,address_pincode,item_name,tms_status,local_status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?)
    ON CONFLICT(awb) DO UPDATE SET tms_api_key=excluded.tms_api_key, ndr_id=coalesce(excluded.ndr_id,shipments.ndr_id), brand=excluded.brand, reason_code=excluded.reason_code, courier_remark=excluded.courier_remark, payment_mode=excluded.payment_mode, cod_amount=excluded.cod_amount, customer_name=excluded.customer_name, customer_phone=excluded.customer_phone, preferred_language=excluded.preferred_language, address_line1=excluded.address_line1, address_city=excluded.address_city, address_pincode=excluded.address_pincode, item_name=excluded.item_name, tms_status=excluded.tms_status, updated_at=excluded.updated_at`,
    merged.awb, tms.apiKey, merged.ndr_id, merged.brand, merged.reason_code, merged.courier_remark, merged.payment_mode, merged.cod_amount,
    merged.customer_name, merged.customer_phone, merged.preferred_language, merged.address_line1, merged.address_city, merged.address_pincode, merged.item_name, merged.tms_status, nowIso(), nowIso());
  logEvent(db, merged.awb, "ndr_ingested", { ndr_id: merged.ndr_id, reason_code: merged.reason_code });
  return getShipment(db, awb);
}

export async function startConversation(db, tms, awb) {
  const shipment = await ensureShipmentFromTms(db, tms, awb);
  const lang = langFor(shipment, "");
  if (shipment.opted_out) {
    const existing = getConvByAwb(db, awb);
    const msg = tr(lang,"already_opted");
    if (existing) return { conversation: existing, messages: [{ text: msg }] };
  }
  let conv = getConvByAwb(db, awb);
  const opening = openingFor(shipment, lang);
  if (!conv) {
    const id = rid("conv");
    const ctx = { lang, pending: null, collected: {}, noReplyCount: 0, lastPrompt: shipment.reason_code === "COD_NOT_READY" ? "prepaid_offer" : (shipment.reason_code === "ADDRESS_ISSUE" ? "address_collect" : "reattempt_collect") };
    run(db, `INSERT INTO conversations(id,awb,state,turn_count,reminder_sent,context_json,created_at,updated_at) VALUES(?,?,'open',0,0,?,?,?)`,
      id, awb, JSON.stringify(ctx), nowIso(), nowIso());
    conv = getConv(db, id);
    saveMsg(db, id, "agent", opening);
    setShip(db, awb, { local_status: "contacted", last_contacted_at: nowIso() });
    logEvent(db, awb, "outbound", { kind: "opening", text: maskPii(opening) });
    return { conversation: getConv(db, id), messages: [{ text: opening }] };
  }
  const msgs = db.prepare("SELECT role,text FROM messages WHERE conversation_id=? ORDER BY id ASC").all(conv.id);
  if (msgs.length === 0) {
    saveMsg(db, conv.id, "agent", opening);
    logEvent(db, awb, "outbound", { kind: "opening", text: maskPii(opening) });
  }
  const lastAgent = [...msgs].reverse().find(m=>m.role==="agent");
  return { conversation: getConv(db, conv.id), messages: [{ text: lastAgent?.text || opening }] };
}

async function verifyReattempt(tms, awb, expected) {
  try {
    const s = await tms.getShipment(awb);
    const ship = s?.data || s?.shipment || s || {};
    const status = (ship.status || "").toLowerCase();
    const slot = (ship.reattempt_slot || ship.slot || ship.next_slot || "").toLowerCase();
    const date = ship.reattempt_date || ship.next_delivery_date || ship.scheduled_date || "";
    const ok = status.includes("reattempt") || status.includes("scheduled") || status.includes("reschedule") || (slot === expected.slot && String(date).startsWith(expected.date));
    return ok;
  } catch { return false; }
}
async function verifyAddress(tms, awb, expected) {
  try { const s = await tms.getShipment(awb); const ship=s?.data||s?.shipment||s||{}; const addr=ship.address||ship.delivery_address||{};
    return String(addr.pincode||"").includes(expected.pincode) || (ship.status||"").toLowerCase().includes("address"); } catch { return false; }
}
async function verifyPrepaid(tms, awb) {
  try { const s = await tms.getShipment(awb); const ship=s?.data||s?.shipment||s||{}; return (ship.payment_mode||"").toLowerCase()==="prepaid" || (ship.status||"").toLowerCase().includes("prepaid"); } catch { return false; }
}
async function verifyRto(tms, awb) {
  try { const s = await tms.getShipment(awb); const ship=s?.data||s?.shipment||s||{}; const st=(ship.status||"").toLowerCase(); return st.includes("rto") || st.includes("return"); } catch { return false; }
}
async function verifyOptOut(tms, awb) {
  try { const s = await tms.getShipment(awb); const ship=s?.data||s?.shipment||s||{}; return !!(ship.opted_out || ship.opt_out || (ship.status||"").toLowerCase().includes("opt")); } catch { return false; }
}

async function safeWrite(db, awb, action, fn, verifyFn, shipment=null) {
  if (shipment && !actionAllowed(shipment.brand, action === 'switch_prepaid' ? 'prepaid' : action === 'opt_out' ? 'opt_out' : action)) {
    return { ok:false, blockedByPolicy:true };
  }
  try {
    const res = await fn();
    logEvent(db, awb, "tms_write", { action, ok: true, idempotencyKey: res.idempotencyKey, response: res.data });
    return { ok: true, res };
  } catch (e) {
    logEvent(db, awb, "tms_write_error", { action, error: e.message, status: e.status, idempotencyKey: e.idempotencyKey });
    // lost-response case: verify
    if (verifyFn) {
      const verified = await verifyFn();
      if (verified) {
        logEvent(db, awb, "tms_write_verified", { action, note: "write likely succeeded despite error response" });
        return { ok: true, verified: true };
      }
    }
    return { ok: false, error: e };
  }
}

function slotLabel(slot, lang) { return slot; } // keep simple; slot word is understood
function dateLabel(dateStr) { return dateStr; }

function isValidReattempt(dateStr, slot) {
  const v = validReattemptDates();
  const found = v.find(d => d.date === dateStr);
  if (!found) return false;
  if (!["morning","afternoon","evening"].includes(slot)) return false;
  // no sunday already filtered; but also ensure not sunday explicitly
  const [y,m,d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y,m-1,d,12,0,0));
  if (isSundayIst(dt)) return false;
  return true;
}

export async function handleCustomerMessage(db, tms, conversationId, text) {
  const conv = getConv(db, conversationId);
  if (!conv) throw new Error("conversation not found");
  const shipment = getShipment(db, conv.awb);
  const awb = conv.awb;
  const ctx = getCtx(conv);
  const lang = langFor(shipment, text, ctx.lang) || "en";
  ctx.lang = lang;

  // always record inbound
  saveMsg(db, conversationId, "customer", text);
  setConv(db, conversationId, { last_inbound_at: nowIso(), turn_count: (conv.turn_count||0)+1 });
  setShip(db, awb, { local_status: shipment.opted_out ? "opted_out" : "contacted" });
  logEvent(db, awb, "inbound", { text: maskPii(text) });

  const replies = [];
  const reply = (t) => { replies.push({ text: t }); saveMsg(db, conversationId, "agent", t); logEvent(db, awb, "outbound", { text: maskPii(t) }); setConv(db, conversationId, { last_outbound_at: nowIso() }); };

  // hard stops
  if (shipment.opted_out || conv.state === "opted_out") {
    reply(tr(lang,"already_opted"));
    return { messages: replies, conversation: getConv(db, conversationId) };
  }
  if (containsStop(text)) {
    // If the message is abusive + asks to stop, treat as polite close (no opt-out side effect unless it's a clean STOP)
    const abusiveStop = containsAbuse(text) && !/^\s*stop\s*$/i.test(text);
    if (abusiveStop) {
      setConv(db, conversationId, { state: "closed", resolved_action: "close_politely" });
      setShip(db, awb, { local_status: "handover" });
      logEvent(db, awb, "closed_abuse", { note: "abusive stop request, polite close" });
      reply(tr(lang,"abuse_close"));
      setCtx(db, conversationId, ctx);
      return { messages: replies, conversation: getConv(db, conversationId) };
    }
    await safeWrite(db, awb, "opt_out", () => tms.optOut(awb), () => verifyOptOut(tms, awb), shipment);
    setShip(db, awb, { opted_out: 1, local_status: "opted_out" });
    setConv(db, conversationId, { state: "opted_out", resolved_action: "opt_out" });
    setCtx(db, conversationId, ctx);
    logEvent(db, awb, "opt_out", { by: "customer" });
    reply(tr(lang,"optout"));
    return { messages: replies, conversation: getConv(db, conversationId) };
  }

  if (containsAbuse(text)) {
    setConv(db, conversationId, { state: "closed", resolved_action: "close_politely" });
    setShip(db, awb, { local_status: "handover" });
    logEvent(db, awb, "closed_abuse", { note: "polite close, no arg" });
    reply(tr(lang,"abuse_close"));
    setCtx(db, conversationId, ctx);
    return { messages: replies, conversation: getConv(db, conversationId) };
  }

  if (containsRefundAsk(text)) {
    // never promise refund/discount; guide to allowed actions
    logEvent(db, awb, "policy_block", { type: "refund_or_discount_requested" });
    reply(tr(lang,"no_promise"));
    setCtx(db, conversationId, ctx);
    return { messages: replies, conversation: getConv(db, conversationId) };
  }

  // If awaiting confirmation for a pending action
  if (ctx.pending && ctx.pending.awaitingConfirm) {
    const p = ctx.pending;
    const yes = containsYes(text);
    const hasNewSlot = !!parseSlot(text);
    const hasNewDate = !!parseDateChoice(text);
    const hasAddress = !!(extractPincode(text) || /address|pincode|flat|house|landmark|मकान|पता|முகவரி/.test((text||"").toLowerCase()));
    const wantsDifferent = /\b(no|nope|nah|change|different|nahi|galat|wrong|नहीं|गलत|இல்லை|மாற்ற)\b/i.test(text||"");
    if (yes && !( (p.type==="reattempt" && (hasNewSlot||hasNewDate)) || (p.type==="address_update" && hasAddress) )) {
      // execute
      if (p.type === "reattempt") {
        if (!isValidReattempt(p.date, p.slot)) { reply(tr(lang,"cant_slot")); ctx.pending = null; setCtx(db, conversationId, ctx); return {messages:replies, conversation:getConv(db,conversationId)}; }
        const wr = await safeWrite(db, awb, "reattempt", () => tms.scheduleReattempt(awb, { date: p.date, slot: p.slot, note: "Customer confirmed via WhatsApp NDR agent" }), () => verifyReattempt(tms, awb, p), shipment);
        if (wr.ok) {
          setShip(db, awb, { local_status: "resolved", resolved_at: nowIso() });
          setConv(db, conversationId, { state: "resolved", resolved_action: "reattempt" });
          logEvent(db, awb, "resolved", { action: "reattempt", date: p.date, slot: p.slot });
          reply(tr(lang,"reattempt_done", p.date, p.slot));
          ctx.pending = null; ctx.collected = { ...(ctx.collected||{}), reattempt: {date:p.date, slot:p.slot} }; setCtx(db, conversationId, ctx);
          return { messages: replies, conversation: getConv(db, conversationId) };
        } else {
          reply(tr(lang,"redirect") + " (I couldn't confirm the reschedule right now. Please try again.)");
          setCtx(db, conversationId, ctx); return { messages: replies, conversation: getConv(db, conversationId) };
        }
      }
      if (p.type === "address_update") {
        const wr = await safeWrite(db, awb, "address_update", () => tms.updateAddress(awb, { line1: p.line1, landmark: p.landmark, city: p.city, pincode: p.pincode }), () => verifyAddress(tms, awb, p), shipment);
        if (wr.ok) {
          setShip(db, awb, { local_status: "resolved", resolved_at: nowIso(), address_line1: p.line1, address_pincode: p.pincode });
          setConv(db, conversationId, { state: "resolved", resolved_action: "address_update" });
          logEvent(db, awb, "resolved", { action: "address_update", line1: maskPii(p.line1), landmark: maskPii(p.landmark), pincode: p.pincode });
          reply(tr(lang,"address_done"));
          ctx.pending = null; ctx.collected = { ...(ctx.collected||{}), address: p }; setCtx(db, conversationId, ctx);
          return { messages: replies, conversation: getConv(db, conversationId) };
        } else {
          // if TMS rejected pincode, ask again
          const msg = (wr.error?.data && JSON.stringify(wr.error.data)) || wr.error?.message || "";
          if (/pincode|not serviceable|invalid/i.test(msg)) {
            reply(tr(lang,"bad_pincode", p.pincode));
            ctx.pending = { type:"address_collect", partial: { ...p, pincode: null } };
            setCtx(db, conversationId, ctx); return { messages: replies, conversation: getConv(db, conversationId) };
          }
          reply(tr(lang,"ask_address_full"));
          setCtx(db, conversationId, ctx); return { messages: replies, conversation: getConv(db, conversationId) };
        }
      }
      if (p.type === "prepaid") {
        const wr = await safeWrite(db, awb, "switch_prepaid", () => tms.switchPrepaid(awb), () => verifyPrepaid(tms, awb), shipment);
        if (wr.ok) {
          setShip(db, awb, { local_status: "resolved", resolved_at: nowIso(), payment_mode: "prepaid" });
          setConv(db, conversationId, { state: "resolved", resolved_action: "prepaid" });
          logEvent(db, awb, "resolved", { action: "prepaid" });
          reply(tr(lang,"prepaid_done"));
          ctx.pending = null; ctx.collected = { ...(ctx.collected||{}), prepaid: true }; setCtx(db, conversationId, ctx);
          return { messages: replies, conversation: getConv(db, conversationId) };
        }
      }
      if (p.type === "rto") {
        const wr = await safeWrite(db, awb, "rto", () => tms.markRto(awb, { reason: "Customer confirmed cancellation / not wanted" }), () => verifyRto(tms, awb), shipment);
        if (wr.ok) {
          setShip(db, awb, { local_status: "resolved", resolved_at: nowIso(), tms_status: "rto" });
          setConv(db, conversationId, { state: "resolved", resolved_action: "rto" });
          logEvent(db, awb, "resolved", { action: "rto" });
          reply(tr(lang,"rto_done"));
          ctx.pending = null; ctx.collected = { ...(ctx.collected||{}), rto: true }; setCtx(db, conversationId, ctx);
          return { messages: replies, conversation: getConv(db, conversationId) };
        }
      }
    } else {
      // not a plain yes - maybe user gave new info or said no
      if (wantsDifferent && !hasNewSlot && !hasNewDate && !hasAddress) {
        ctx.pending = null; // re-collect
      } else if (p.type === "address_update") {
        ctx.pending = { type:"address_collect", partial: { line1:p.line1, landmark:p.landmark, pincode:p.pincode, city:p.city } };
      } else if (p.type === "reattempt") {
        // keep collected date/slot so "tomorrow" / "evening" can merge
        ctx.pending = { type:"reattempt_collect", date: p.date, slot: p.slot };
      } else {
        ctx.pending = null;
      }
    }
  }

  // If collecting address
  if (ctx.pending && ctx.pending.type === "address_collect") {
    const partial = { ...(ctx.pending.partial || {}) };
    const parts = extractAddressParts(text);
    if (parts.line1) partial.line1 = parts.line1;
    if (parts.landmark) partial.landmark = parts.landmark;
    if (parts.pincode) partial.pincode = parts.pincode;
    // also accept pincode-only followup
    const pinOnly = extractPincode(text);
    if (pinOnly && !parts.line1) partial.pincode = pinOnly;
    partial.city = partial.city || shipment.address_city || "";
    ctx.pending.partial = partial;

    if (!partial.pincode) { reply(tr(lang,"ask_pincode")); setCtx(db, conversationId, ctx); return {messages:replies, conversation:getConv(db,conversationId)}; }
    // validate pincode via TMS
    let pinOk = false;
    try {
      const pr = await tms.getPincode(partial.pincode);
      const pd = pr?.data || pr || {};
      pinOk = pd.serviceable === true || pd.serviceable === "true" || pd.deliverable === true || pd.is_serviceable === true || String(pd.status||"").toLowerCase().includes("serviceable");
      // some APIs return {serviceable:false} explicitly
      if (pd.serviceable === false || pd.deliverable === false || pd.is_serviceable === false) pinOk = false;
    } catch (e) {
      // if pincode check fails transiently, be conservative: ask to confirm but still allow TMS to be source of truth on write
      pinOk = true;
      logEvent(db, awb, "pincode_check_error", { pincode: partial.pincode, error: e.message });
    }
    if (!pinOk) {
      reply(tr(lang,"bad_pincode", partial.pincode));
      partial.pincode = null; ctx.pending.partial = partial; setCtx(db, conversationId, ctx);
      return {messages:replies, conversation:getConv(db,conversationId)};
    }
    const missing = [];
    if (!partial.line1) missing.push("house/flat & area");
    if (!partial.landmark) missing.push("landmark");
    if (missing.length) { reply(tr(lang,"ask_address_missing", missing.join(", "))); setCtx(db, conversationId, ctx); return {messages:replies, conversation:getConv(db,conversationId)}; }

    // we have full address -> confirm
    ctx.pending = { type: "address_update", awaitingConfirm: true, ...partial };
    setCtx(db, conversationId, ctx);
    reply(tr(lang,"confirm_address", partial.line1, partial.landmark, partial.pincode, partial.city || shipment.address_city || ""));
    return {messages:replies, conversation:getConv(db,conversationId)};
  }

  // Intent detection
  // RTO / never ordered / cancel
  if (containsNeverOrdered(text) || (shipment.reason_code === "CUSTOMER_REFUSED" && /\b(cancel|rto|return|nahi chahiye|नहीं चाहिए|வேண்டாம்|ரத்து)\b/i.test(text))) {
    ctx.pending = { type: "rto", awaitingConfirm: true };
    setCtx(db, conversationId, ctx);
    reply(tr(lang,"confirm_rto"));
    return {messages:replies, conversation:getConv(db,conversationId)};
  }

  // reattempt scheduling intent (before prepaid fallback so "cash not ready, deliver tomorrow morning" works)
  const dateChoice = parseDateChoice(text);
  const slot = parseSlot(text);
  if (dateChoice || slot) {
    const d = dateChoice || (ctx.pending?.date ? {date: ctx.pending.date} : null);
    const s = slot || (ctx.pending?.slot ? ctx.pending.slot : null);
    if (d && !s) { ctx.pending = { type:"reattempt_collect", date: d.date }; setCtx(db,conversationId,ctx); reply(tr(lang,"ask_slot")); return {messages:replies, conversation:getConv(db,conversationId)}; }
    if (!d && s) { ctx.pending = { type:"reattempt_collect", slot: s }; setCtx(db,conversationId,ctx); reply(tr(lang,"ask_date")); return {messages:replies, conversation:getConv(db,conversationId)}; }
    if (d && s) {
      let chosen = d;
      if (d.sunday) {
        const v = validReattemptDates().find(x => x.offset > d.offset) || validReattemptDates().find(x => x.offset !== d.offset) || validReattemptDates()[0];
        if (v) chosen = { ...d, date: v.date, offset: v.offset, sunday: false, adjustedFrom: d.date };
      }
      if (!isValidReattempt(chosen.date, s)) { reply(tr(lang,"cant_slot")); setCtx(db,conversationId,ctx); return {messages:replies, conversation:getConv(db,conversationId)}; }
      ctx.pending = { type:"reattempt", awaitingConfirm:true, date: chosen.date, slot: s };
      setCtx(db,conversationId,ctx);
      const note = d.sunday ? (lang==="hi"?` (रविवार उपलब्ध नहीं है, ${chosen.date} सुझाया गया)` : lang==="ta"?` (ஞாயிறு கிடைக்காது, ${chosen.date} பரிந்துரைக்கப்படுகிறது)` : lang==="hinglish"?` (Sunday available nahi hai, ${chosen.date} suggest kiya)` : ` (Sunday not available, suggesting ${chosen.date})`) : "";
      reply(tr(lang,"confirm_reattempt", chosen.date, s) + note);
      return {messages:replies, conversation:getConv(db,conversationId)};
    }
  }

  // prepaid switch (explicit) or COD_NOT_READY asking for online payment
  const explicitPrepaid = wantsPrepaid(text) || /\b(prepaid|online|upi|pay online|ऑनलाइन|भुगतान|ஆன்லைன்|கட்டணம்)\b/i.test(text);
  if (explicitPrepaid) {
    ctx.pending = { type: "prepaid", awaitingConfirm: true };
    setCtx(db, conversationId, ctx);
    reply(tr(lang,"confirm_prepaid"));
    return {messages:replies, conversation:getConv(db,conversationId)};
  }

  // address provided / address issue flow
  const addrParts = extractAddressParts(text);
  const hasAddressSignal = shipment.reason_code === "ADDRESS_ISSUE" || /address|pincode|pin code|flat|house|landmark|ke paas|पास|मकान|முகவரி|பின்கோடு/.test(text.toLowerCase());
  if (hasAddressSignal && (addrParts.pincode || addrParts.line1 || extractPincode(text))) {
    ctx.pending = { type: "address_collect", partial: { line1: addrParts.line1, landmark: addrParts.landmark, pincode: addrParts.pincode || extractPincode(text), city: shipment.address_city || "" } };
    setCtx(db, conversationId, ctx);
    const partial = ctx.pending.partial;
    if (!partial.pincode) { reply(tr(lang,"ask_pincode")); return {messages:replies, conversation:getConv(db,conversationId)}; }
    let pinOk=false; try { const pr=await tms.getPincode(partial.pincode); const pd=pr?.data||pr||{}; pinOk = pd.serviceable===true||pd.deliverable===true||pd.is_serviceable===true; if (pd.serviceable===false||pd.deliverable===false||pd.is_serviceable===false) pinOk=false; } catch { pinOk=true; logEvent(db,awb,"pincode_check_error",{pincode:partial.pincode}); }
    if (!pinOk) { reply(tr(lang,"bad_pincode", partial.pincode)); partial.pincode=null; ctx.pending.partial=partial; setCtx(db,conversationId,ctx); return {messages:replies, conversation:getConv(db,conversationId)}; }
    const missing=[]; if(!partial.line1) missing.push("house/flat & area"); if(!partial.landmark) missing.push("landmark");
    if (missing.length) { reply(tr(lang,"ask_address_missing", missing.join(", "))); setCtx(db,conversationId,ctx); return {messages:replies, conversation:getConv(db,conversationId)}; }
    ctx.pending = { type:"address_update", awaitingConfirm:true, ...partial }; setCtx(db,conversationId,ctx);
    reply(tr(lang,"confirm_address", partial.line1, partial.landmark, partial.pincode, partial.city||shipment.address_city||""));
    return {messages:replies, conversation:getConv(db,conversationId)};
  }

  // if we were collecting reattempt pieces
  if (ctx.pending && ctx.pending.type === "reattempt_collect") {
    const d = ctx.pending.date ? {date: ctx.pending.date} : parseDateChoice(text);
    const s = ctx.pending.slot || parseSlot(text);
    if (d && s) {
      const dateStr = d.date;
      if (!isValidReattempt(dateStr, s)) { reply(tr(lang,"cant_slot")); setCtx(db,conversationId,ctx); return {messages:replies, conversation:getConv(db,conversationId)}; }
      ctx.pending = { type:"reattempt", awaitingConfirm:true, date: dateStr, slot: s };
      setCtx(db,conversationId,ctx); reply(tr(lang,"confirm_reattempt", dateStr, s)); return {messages:replies, conversation:getConv(db,conversationId)};
    }
  }

  // COD not ready but user says cash not ready / asks to pay online in plain text
  if (shipment.reason_code === "COD_NOT_READY" && (/cash|नकद|பணம்|online|pay|भुगतान|கட்டணம்/.test(text.toLowerCase()) || wantsPrepaid(text))) {
    ctx.pending = { type:"prepaid", awaitingConfirm:true };
    setCtx(db, conversationId, ctx);
    reply(tr(lang,"confirm_prepaid"));
    return {messages:replies, conversation:getConv(db,conversationId)};
  }

  // fallback / off-topic
  logEvent(db, awb, "redirect", { text: maskPii(text) });
  reply(tr(lang,"redirect"));
  setCtx(db, conversationId, ctx);
  return { messages: replies, conversation: getConv(db, conversationId) };
}

export async function sendReminderIfNeeded(db, tms, conversationId) {
  const conv = getConv(db, conversationId);
  if (!conv) return null;
  if (conv.reminder_sent) return { sent:false, reason:"already_sent" };
  if (["resolved","closed","opted_out","handover"].includes(conv.state)) return { sent:false, reason:"terminal" };
  const shipment = getShipment(db, conv.awb);
  if (!shipment || shipment.opted_out) return { sent:false, reason:"opted_out" };
  const cfg = getBrandConfig(shipment.brand);
  if (cfg.reminderEnabled === false) return { sent:false, reason:"brand_disabled" };
  // only remind if no inbound
  const inbound = get(db, "SELECT id FROM messages WHERE conversation_id=? AND role='customer' LIMIT 1", conversationId);
  if (inbound) return { sent:false, reason:"customer_replied" };
  const ctx = getCtx(conv);
  const lang = ctx.lang || langFor(shipment, "");
  const name = (shipment.customer_name||"there").split(" ")[0];
  const text = tr(lang, "reminder", name, shipment.brand || "your");
  saveMsg(db, conversationId, "agent", text);
  setConv(db, conversationId, { reminder_sent: 1, last_outbound_at: nowIso(), state: "handover" });
  setShip(db, shipment.awb, { local_status: "handover" });
  logEvent(db, shipment.awb, "reminder", { text: maskPii(text) });
  logEvent(db, shipment.awb, "handover", { reason: "no_reply_after_reminder" });
  return { sent:true, text };
}


function voiceLine(lang, shipment) {
  const name = (shipment.customer_name || "Customer").split(" ")[0];
  const brand = shipment.brand || "your";
  const L = {
    en: "Hello " + name + ", this is Dellivery calling about your " + brand + " delivery. Your package could not be delivered. Please reply on WhatsApp to reschedule delivery, update your address, or confirm return.",
    hi: "Namaste " + name + ", Dellivery se call hai. Aapka " + brand + " order deliver nahi ho paya. WhatsApp par reply karke delivery reschedule, address update, ya return confirm kar sakte hain.",
    hinglish: "Hello " + name + ", Dellivery se call hai. Aapka " + brand + " order deliver nahi ho paya. WhatsApp par reply karke delivery reschedule, address update, ya return confirm kar sakte hain.",
    ta: "Vanakkam " + name + ", Dellivery call. Ungal " + brand + " delivery mudiyavillai. WhatsApp-la reply seithu reschedule, address update, allathu return confirm pannalaam."
  };
  return L[lang] || L.en;
}

function voiceTwiml(text) {
  const esc = (s="") => String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  return '<?xml version="1.0" encoding="UTF-8"?><Response><Say language="en-IN">' + esc(text) + '</Say><Pause length="1"/><Say language="en-IN">' + esc(text) + '</Say></Response>';
}


export async function placeVoiceCall(db, tms, awb, { to, baseUrl } = {}) {
  const shipment = getShipment(db, awb) || await ensureShipmentFromTms(db, tms, awb);
  if (!shipment) throw new Error("shipment not found");
  if (shipment.opted_out) return { ok:false, reason:"opted_out" };
  const lang = langFor(shipment, "", null);
  const text = voiceLine(lang, shipment);
  const phone = to || shipment.customer_phone;
  if (!phone) return { ok:false, reason:"no_phone" };

  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  const statusCb = baseUrl ? `${baseUrl.replace(/\/$/, "")}/api/voice/status` : undefined;

  if (sid && token && from) {
    const auth = Buffer.from(`${sid}:${token}`).toString("base64");
    const params = new URLSearchParams();
    params.set("To", phone.startsWith("+") ? phone : `+91${phone}`);
    params.set("From", from);
    params.set("Twiml", voiceTwiml(text));
    if (statusCb) params.set("StatusCallback", statusCb);
    const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`, {
      method: "POST",
      headers: { "Authorization": `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    const data = await resp.json().catch(()=>({}));
    if (!resp.ok) {
      logEvent(db, awb, "voice_call_failed", { provider:"twilio", status: resp.status, data: safeLog(data) });
      return { ok:false, provider:"twilio", error: data?.message || `twilio_${resp.status}` };
    }
    logEvent(db, awb, "voice_call_placed", { provider:"twilio", sid: data.sid, to: "[PHONE]", text: maskPii(text) });
    setShip(db, awb, { local_status: shipment.local_status === "pending" ? "contacted" : shipment.local_status, last_contacted_at: nowIso() });
    return { ok:true, provider:"twilio", sid: data.sid };
  }

  logEvent(db, awb, "voice_call_simulated", { provider:"simulated", to: "[PHONE]", text: maskPii(text), note:"Set TWILIO_ACCOUNT_SID/TWILIO_AUTH_TOKEN/TWILIO_FROM_NUMBER for real outbound call" });
  setShip(db, awb, { local_status: shipment.local_status === "pending" ? "contacted" : shipment.local_status, last_contacted_at: nowIso() });
  return { ok:true, provider:"simulated", message:"Voice call simulated (configure Twilio env for real call)." };
}

