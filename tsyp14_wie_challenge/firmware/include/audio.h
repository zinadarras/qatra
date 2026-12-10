#pragma once
// Numéros des pistes sur la carte SD du DFPlayer : /mp3/0001.mp3, /mp3/0002.mp3, ...
// Référence commune avec backend/app/audio.py (voir docs/audio.md).
enum Piste : uint8_t {
  AUDIO_DEBUT_ZHAR      = 1,   // بدينا تقطيرة الزهر
  AUDIO_DEBUT_WARD      = 2,   // بدينا تقطيرة الورد
  AUDIO_DEBUT_ATARCHIA  = 3,   // بدينا تقطيرة العطرشية
  AUDIO_CHANGER_EAU     = 4,   // بدّلي الماء، الماء سخون
  AUDIO_PESER_EAU       = 5,   // كملت التقطيرة؟ حطّي الماء على الميزان واضغطي
  AUDIO_EAU_ENREGISTREE = 6,   // تسجّل الماء، يعطيك الصحة
  AUDIO_BALANCE_VIDE    = 7,   // حطّي الفلور على الميزان
  AUDIO_HORS_LIGNE      = 8,   // ما فماش كونكسيون، المعطيات محفوظة
  AUDIO_DECIDER         = 9,   // التقطيرة كملت، شوفي التليفون باش تقرري
  AUDIO_ARROSER         = 10,  // اسقي الشجر (module verger)
  AUDIO_ERREUR          = 11,  // عاودي من فضلك
  AUDIO_TARE_OK         = 12,  // تسجّل وزن البيدون الفارغ
  AUDIO_COMMANDE        = 13,  // جاتك طلبية جديدة
};
