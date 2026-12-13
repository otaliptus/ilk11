// Small SVG flags in public/flags (flag-icons, MIT), by the Turkish country names used in the data.
const COUNTRY_ISO: Record<string, string> = {
  Türkiye: "TR", Brezilya: "BR", Portekiz: "PT", Kamerun: "CM", Nijerya: "NG", Senegal: "SN",
  "Bosna-Hersek": "BA", Fransa: "FR", Sırbistan: "RS", Gana: "GH", Arjantin: "AR", Romanya: "RO",
  Fas: "MA", Çekya: "CZ", Almanya: "DE", Slovakya: "SK", Hırvatistan: "HR", Bulgaristan: "BG",
  İsveç: "SE", Polonya: "PL", "Fildişi Sahili": "CI", Hollanda: "NL", "Demokratik Kongo": "CD",
  Yunanistan: "GR", Belçika: "BE", Mısır: "EG", Kolombiya: "CO", Uruguay: "UY", Tunus: "TN",
  Kosova: "XK", Mali: "ML", Gine: "GN", Slovenya: "SI", Danimarka: "DK", İtalya: "IT", İspanya: "ES",
  Arnavutluk: "AL", Avustralya: "AU", Şili: "CL", Avusturya: "AT", Cezayir: "DZ", Norveç: "NO",
  "Kuzey Makedonya": "MK", Kanada: "CA", Surinam: "SR", Angola: "AO", İngiltere: "GB-ENG",
  Ukrayna: "UA", İsviçre: "CH", Paraguay: "PY", Macaristan: "HU", "Yeşil Burun Adaları": "CV",
  "Burkina Faso": "BF", Gabon: "GA", Litvanya: "LT", Kongo: "CG", Gürcistan: "GE", Rusya: "RU",
  İsrail: "IL", Belarus: "BY", İran: "IR", Moldova: "MD", "The Gambia": "GM", "Kosta Rika": "CR",
  ABD: "US", "Güney Afrika": "ZA", Azerbaycan: "AZ", Karadağ: "ME", Ekvador: "EC", "Güney Kore": "KR",
  İzlanda: "IS", "Gine-Bissau": "GW", Togo: "TG", Özbekistan: "UZ", Venezuela: "VE", Irak: "IQ",
  Benin: "BJ", Finlandiya: "FI", Liberya: "LR", Meksika: "MX", Japonya: "JP", "Sierra Leone": "SL",
  Malaysia: "MY", Jamaika: "JM", İskoçya: "GB-SCT", Namibya: "NA", Martinik: "MQ", Burundi: "BI",
  Çad: "TD", Bolivya: "BO", Honduras: "HN", Moritanya: "MR", Curaçao: "CW", Zimbabve: "ZW", Peru: "PE",
  Libya: "LY", Tanzanya: "TZ", Katar: "QA", Haiti: "HT", Kazakistan: "KZ", Suriye: "SY",
  Guadeloupe: "GP", "Ekvator Ginesi": "GQ", Komorlar: "KM", Uganda: "UG", Aruba: "AW", Kıbrıs: "CY",
  Lübnan: "LB", Ruanda: "RW", "Trinidad and Tobago": "TT", İrlanda: "IE", Bahrain: "BH",
  "Orta Afrika Cumhuriyeti": "CF", Letonya: "LV", Zambiya: "ZM", Kenya: "KE", Indonesia: "ID",
  Estonya: "EE", Luxembourg: "LU", "Yeni Zelanda": "NZ", "Sao Tome and Principe": "ST",
  "Kuzey İrlanda": "GB", Liechtenstein: "LI", Pakistan: "PK", Etiyopya: "ET", Çin: "CN",
  Philippines: "PH", Panama: "PA",
  Bahreyn: "BH", Endonezya: "ID", Lüksemburg: "LU", Malezya: "MY", Filipinler: "PH",
  "São Tomé ve Príncipe": "ST", Gambiya: "GM", "Trinidad ve Tobago": "TT",
}

// Lowercase file name in public/flags, or "" when there is no flag for the country.
export function flagCode(country: string): string {
  return COUNTRY_ISO[country]?.toLowerCase() ?? ""
}
