import React from 'react';
import { Link } from 'react-router-dom';
import { useLang } from '../context/LangContext';

const sections = {
  en: [
    ['Information we collect', 'When you sign in with Google, MixSocial receives your verified email address, display name, Google account identifier, and optional profile image. We also store content and activity you choose to add, such as cocktail posts, photos, saved recipes, ratings, follows, likes, and bar preferences.'],
    ['How we use information', 'We use this information to authenticate you, create and maintain your profile, provide community and recipe features, protect the service, and improve reliability. We do not sell your personal information.'],
    ['Google user data', "MixSocial's use and transfer of information received from Google APIs complies with the Google API Services User Data Policy, including the Limited Use requirements. We request only the basic identity information needed for sign-in."],
    ['Storage and sharing', 'Application data is processed by service providers that host MixSocial, including Cloudflare. Information may be disclosed when required by law, to protect users or the service, or to vendors that process it on our behalf under appropriate safeguards.'],
    ['Retention and deletion', 'We retain account information while your account is active and as needed to operate or protect the service. You may request deletion of your account and associated personal information by contacting us. Some limited records may be retained where legally required or necessary for security.'],
    ['Your choices', 'You can edit your profile and control the content you publish. You can revoke MixSocial access from your Google Account settings at any time. Revoking access stops future Google sign-in but does not automatically delete information already stored by MixSocial.'],
    ['Contact', 'For privacy questions or account-deletion requests, contact trzmur@gmail.com.'],
  ],
  he: [
    ['המידע שאנו אוספים', 'בעת כניסה עם Google, ‏MixSocial מקבלת את כתובת האימייל המאומתת, שם התצוגה, מזהה חשבון Google ותמונת פרופיל אופציונלית. אנו שומרים גם תוכן ופעילות שבחרת להוסיף, כגון פוסטים ותמונות של קוקטיילים, מתכונים שמורים, דירוגים, עוקבים, לייקים והעדפות הבר שלך.'],
    ['כיצד אנו משתמשים במידע', 'המידע משמש לאימות זהותך, ליצירה ולתחזוקה של הפרופיל, להפעלת תכונות הקהילה והמתכונים, להגנת השירות ולשיפור אמינותו. איננו מוכרים את המידע האישי שלך.'],
    ['נתוני משתמש מ‑Google', 'השימוש וההעברה של מידע המתקבל מממשקי Google נעשים בהתאם למדיניות נתוני המשתמש של Google API Services, לרבות דרישות Limited Use. אנו מבקשים רק פרטי זהות בסיסיים הדרושים להתחברות.'],
    ['אחסון ושיתוף', 'נתוני האפליקציה מעובדים בידי ספקים המארחים את MixSocial, לרבות Cloudflare. מידע עשוי להימסר כאשר החוק מחייב זאת, לשם הגנת המשתמשים או השירות, או לספקים המעבדים אותו עבורנו תחת אמצעי הגנה מתאימים.'],
    ['שמירה ומחיקה', 'אנו שומרים את פרטי החשבון כל עוד החשבון פעיל ובהתאם לצורך בהפעלת השירות ובהגנתו. ניתן לבקש מחיקת חשבון והמידע האישי המשויך אליו באמצעות יצירת קשר. רשומות מוגבלות עשויות להישמר כאשר החוק מחייב זאת או לצורכי אבטחה.'],
    ['הבחירות שלך', 'ניתן לערוך את הפרופיל ולשלוט בתוכן המפורסם. ניתן לבטל את הגישה של MixSocial דרך הגדרות חשבון Google בכל עת. ביטול הגישה מונע כניסות Google עתידיות, אך אינו מוחק אוטומטית מידע שכבר נשמר ב‑MixSocial.'],
    ['יצירת קשר', 'לשאלות פרטיות או לבקשת מחיקת חשבון ניתן לפנות אל trzmur@gmail.com.'],
  ],
};

export default function Privacy() {
  const { lang } = useLang();
  const isHe = lang === 'he';

  return (
    <main className="min-h-screen bg-[#080810] text-white px-6 py-10">
      <div className="max-w-2xl mx-auto">
        <Link to="/login" className="text-purple-400 text-sm hover:text-purple-300">
          {isHe ? '→ חזרה ל‑MixSocial' : '← Back to MixSocial'}
        </Link>
        <div className="text-4xl mt-8 mb-3">🍹</div>
        <h1 className="text-3xl font-bold">{isHe ? 'מדיניות פרטיות' : 'Privacy Policy'}</h1>
        <p className="text-white/40 text-sm mt-2 mb-8">{isHe ? 'עודכן לאחרונה: 24 באוגוסט 2026' : 'Last updated: August 24, 2026'}</p>
        <p className="text-white/70 leading-7 mb-8">
          {isHe
            ? 'מדיניות זו מסבירה איזה מידע MixSocial אוספת, כיצד הוא משמש ומהן האפשרויות העומדות לרשותך.'
            : 'This policy explains what information MixSocial collects, how it is used, and the choices available to you.'}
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
