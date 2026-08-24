import React from 'react';
import { Link } from 'react-router-dom';
import { useLang } from '../context/LangContext';

const sections = {
  en: [
    ['Eligibility and responsible use', 'You may use MixSocial only if you are of legal drinking age in your jurisdiction. Cocktail information is provided for community and educational purposes. Drink responsibly, never drink and drive, and follow local laws.'],
    ['Your account', 'You are responsible for activity performed through your Google-linked account and for keeping access to that Google account secure. Do not impersonate others or misuse the service.'],
    ['Your content', 'You retain ownership of content you submit. By publishing it, you grant MixSocial a non-exclusive license to host, display, reproduce, and distribute it as needed to operate the service. Only upload content you have the right to share.'],
    ['Community rules', 'Do not publish unlawful, threatening, harassing, deceptive, infringing, hateful, sexually exploitative, malicious, or dangerous content. Do not interfere with the service, scrape it abusively, distribute malware, or attempt unauthorized access.'],
    ['Recipes and safety', 'Recipes, measurements, allergy information, and food pairings may be user-generated and may contain errors. Verify ingredients, alcohol content, allergies, and safe preparation yourself. MixSocial is not medical, nutritional, or professional advice.'],
    ['Service availability', 'The service may change, be interrupted, or be discontinued. To the extent permitted by law, MixSocial is provided as-is without warranties, and we are not liable for indirect or consequential losses arising from its use.'],
    ['Enforcement and changes', 'We may restrict access or remove content that violates these terms or threatens the service or its users. These terms may be updated; continued use after an update means you accept the revised terms.'],
    ['Contact', 'Questions about these terms may be sent to trzmur@gmail.com.'],
  ],
  he: [
    ['זכאות ושימוש אחראי', 'השימוש ב‑MixSocial מותר רק למי שהגיע לגיל השתייה החוקי במקום מגוריו. המידע על קוקטיילים ניתן למטרות קהילה ולמידה. יש לשתות באחריות, לעולם לא לנהוג לאחר שתייה ולפעול לפי החוק המקומי.'],
    ['החשבון שלך', 'באחריותך הפעילות המתבצעת באמצעות החשבון המקושר ל‑Google ושמירת הגישה לחשבון Google מאובטחת. אין להתחזות לאחרים או לעשות שימוש לרעה בשירות.'],
    ['התוכן שלך', 'הבעלות בתוכן שהעלית נשארת שלך. בפרסומו ניתן ל‑MixSocial רישיון לא בלעדי לאחסן, להציג, לשכפל ולהפיץ אותו ככל שנדרש להפעלת השירות. יש להעלות רק תוכן שמותר לך לשתף.'],
    ['כללי הקהילה', 'אין לפרסם תוכן בלתי חוקי, מאיים, מטריד, מטעה, מפר זכויות, מסית לשנאה, מנצל מינית, זדוני או מסוכן. אין לשבש את השירות, לאסוף ממנו מידע באופן פוגעני, להפיץ נוזקה או לנסות להשיג גישה לא מורשית.'],
    ['מתכונים ובטיחות', 'מתכונים, מידות, מידע על אלרגיות והתאמות מזון עשויים להיווצר בידי משתמשים ולהכיל טעויות. באחריותך לבדוק מרכיבים, אחוזי אלכוהול, אלרגיות והכנה בטוחה. MixSocial אינה מספקת ייעוץ רפואי, תזונתי או מקצועי.'],
    ['זמינות השירות', 'השירות עשוי להשתנות, להיפסק זמנית או להיסגר. במידה המותרת לפי דין, MixSocial מסופקת כפי שהיא וללא אחריות, ואיננו אחראים לנזקים עקיפים או תוצאתיים הנובעים מהשימוש בה.'],
    ['אכיפה ושינויים', 'אנו רשאים להגביל גישה או להסיר תוכן המפר תנאים אלה או מסכן את השירות או משתמשיו. התנאים עשויים להתעדכן; המשך שימוש לאחר עדכון מהווה הסכמה לנוסח המתוקן.'],
    ['יצירת קשר', 'לשאלות בנוגע לתנאים ניתן לפנות אל trzmur@gmail.com.'],
  ],
};

export default function Terms() {
  const { lang } = useLang();
  const isHe = lang === 'he';

  return (
    <main className="min-h-screen bg-[#080810] text-white px-6 py-10">
      <div className="max-w-2xl mx-auto">
        <Link to="/login" className="text-purple-400 text-sm hover:text-purple-300">
          {isHe ? '→ חזרה ל‑MixSocial' : '← Back to MixSocial'}
        </Link>
        <div className="text-4xl mt-8 mb-3">🍹</div>
        <h1 className="text-3xl font-bold">{isHe ? 'תנאי שימוש' : 'Terms of Service'}</h1>
        <p className="text-white/40 text-sm mt-2 mb-8">{isHe ? 'עודכן לאחרונה: 24 באוגוסט 2026' : 'Last updated: August 24, 2026'}</p>
        <p className="text-white/70 leading-7 mb-8">
          {isHe
            ? 'השימוש ב‑MixSocial כפוף לתנאים הבאים. אם אינך מסכים להם, אין להשתמש בשירות.'
            : 'Your use of MixSocial is subject to these terms. If you do not agree, do not use the service.'}
        </p>
        <div className="space-y-7">
          {sections[lang].map(([title, body]) => (
            <section key={title}>
              <h2 className="text-lg font-semibold mb-2">{title}</h2>
              <p className="text-white/60 leading-7 text-sm">{body}</p>
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
