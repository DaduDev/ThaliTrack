export interface ThemeColors {
  bg: string;
  card: string;
  cardMuted: string;
  cardWarm: string;
  cardGreen: string;
  primary: string;
  primaryLight: string;
  primaryDark: string;
  sage: string;
  sageLight: string;
  sageBorder: string;
  gold: string;
  goldLight: string;
  warning: string;
  warningBg: string;
  warningBorder: string;
  danger: string;
  dangerBg: string;
  info: string;
  infoBg: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  border: string;
  protein: string;
  carbs: string;
  fat: string;
  calories: string;
  ringTrack: string;
  tabBar: string;
  onPrimary: string;
}

export const lightColors: ThemeColors = {
  bg: '#F8F4EE',
  card: '#FFFFFF',
  cardMuted: '#F2ECE2',
  cardWarm: '#FBF1E8',
  cardGreen: '#F2F7F0',
  primary: '#C66324',
  primaryLight: '#FAE9DC',
  primaryDark: '#9A4714',
  sage: '#4E7A4B',
  sageLight: '#E7F1E5',
  sageBorder: '#97BC92',
  gold: '#D4953A',
  goldLight: '#F9EFDC',
  warning: '#9F580A',
  warningBg: '#FDF6E7',
  warningBorder: '#EED6A3',
  danger: '#B42318',
  dangerBg: '#FEF3F2',
  info: '#1D4ED8',
  infoBg: '#EFF6FF',
  text: '#1F1A17',
  textSecondary: '#66584D',
  textMuted: '#94857A',
  border: '#E8DED1',
  protein: '#C66324',
  carbs: '#4E7A4B',
  fat: '#D4953A',
  calories: '#C66324',
  ringTrack: '#EFE7DC',
  tabBar: '#FFFFFF',
  onPrimary: '#FFFFFF',
};

export const darkColors: ThemeColors = {
  bg: '#161210',
  card: '#221C18',
  cardMuted: '#2C241E',
  cardWarm: '#2C2019',
  cardGreen: '#1B251B',
  primary: '#DE7C3E',
  primaryLight: '#3C2518',
  primaryDark: '#F2A36F',
  sage: '#82B57D',
  sageLight: '#223120',
  sageBorder: '#436440',
  gold: '#E5AE58',
  goldLight: '#362A17',
  warning: '#F0B65E',
  warningBg: '#2F2414',
  warningBorder: '#5C441D',
  danger: '#F97066',
  dangerBg: '#361A18',
  info: '#93C5FD',
  infoBg: '#172338',
  text: '#F5EFE8',
  textSecondary: '#C5B5A7',
  textMuted: '#928275',
  border: '#352B25',
  protein: '#DE7C3E',
  carbs: '#82B57D',
  fat: '#E5AE58',
  calories: '#DE7C3E',
  ringTrack: '#332922',
  tabBar: '#1D1714',
  onPrimary: '#FFFFFF',
};

export const theme = {
  colors: lightColors,
  radius: {
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    pill: 999,
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    xxl: 24,
  },
};
