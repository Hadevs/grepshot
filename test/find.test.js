import test from 'node:test';
import assert from 'node:assert/strict';
import { find } from './helpers.js';

const top = (answer) => answer.candidates[0] && `${answer.candidates[0].file}:${answer.candidates[0].line}`;

test('SwiftUI with a string catalog: a German picture leads to English code', () => {
  const app = {
    'App/Localizable.xcstrings': JSON.stringify({
      sourceLanguage: 'en',
      strings: {
        'Delete all recordings': { localizations: { de: { stringUnit: { value: 'Alle Aufnahmen löschen' } } } },
        'This cannot be undone.': { localizations: { de: { stringUnit: { value: 'Das kann nicht rückgängig gemacht werden.' } } } },
      },
    }),
    'App/StorageView.swift': 'struct StorageView: View {\n  var body: some View {\n    Button("Delete all recordings") {}\n    Text("This cannot be undone.")\n  }\n}',
    'App/HomeView.swift': 'struct HomeView: View {\n  var body: some View { Text("Recordings") }\n}',
  };
  const answer = find(app, 'Alle Aufnahmen löschen', 'Das kann nicht rückgängig gemacht werden.');
  assert.equal(answer.verdict, 'found');
  assert.equal(answer.language, 'de');
  assert.equal(answer.candidates[0].file, 'App/StorageView.swift');
  assert.deepEqual(answer.places.map((p) => [p.line, p.key]), [[3, 'Delete all recordings'], [4, 'This cannot be undone.']]);
});

test('Android: string, layout and the Fragment that inflates it', () => {
  const app = {
    'app/src/main/res/values/strings.xml': '<resources><string name="empty_title">Nothing here yet</string><string name="empty_hint">Add your first plant</string></resources>',
    'app/src/main/res/layout/fragment_plants.xml': '<LinearLayout>\n<TextView android:text="@string/empty_title" />\n<TextView android:text="@string/empty_hint" />\n</LinearLayout>',
    'app/src/main/java/PlantsFragment.kt': 'class PlantsFragment : Fragment() {\n  val binding = FragmentPlantsBinding.inflate(inflater)\n}',
  };
  const answer = find(app, 'Nothing here yet', 'Add your first plant');
  assert.deepEqual(answer.candidates.map((c) => c.file), ['app/src/main/res/layout/fragment_plants.xml', 'app/src/main/java/PlantsFragment.kt']);
  assert.equal(answer.candidates[1].line, 2);
  assert.equal(answer.candidates[1].proof[0].from, 'app/src/main/res/layout/fragment_plants.xml');
});

test('Flutter with ARB files', () => {
  const app = {
    'lib/l10n/app_en.arb': '{"inviteTitle":"Invite your friends","inviteBody":"They get a month for free"}',
    'lib/l10n/app_ja.arb': '{"inviteTitle":"友だちを招待する","inviteBody":"1か月無料になります"}',
    'lib/invite_page.dart': 'class InvitePage extends StatelessWidget {\n  Widget build(BuildContext context) => Column(children: [\n    Text(AppLocalizations.of(context)!.inviteTitle),\n    Text(context.l10n.inviteBody),\n  ]);\n}',
    'lib/home_page.dart': "class HomePage extends StatelessWidget {\n  Widget build(BuildContext context) => Text('Home');\n}",
  };
  const answer = find(app, '友だちを招待する', '1か月無料になります');
  assert.equal(answer.candidates[0].file, 'lib/invite_page.dart');
  assert.equal(answer.language, 'ja');
});

test('React Native with i18next and a namespace', () => {
  const app = {
    'src/locales/en/checkout.json': '{"title":"Review your order","pay":"Pay {{sum}} now"}',
    'src/screens/Checkout.tsx': "export function Checkout() {\n  const { t } = useTranslation('checkout');\n  return <View><Text>{t('title')}</Text><Text>{t('pay', { sum })}</Text></View>;\n}",
    'src/screens/Home.tsx': 'export function Home() {\n  return <Text>Welcome back to the shop</Text>;\n}',
  };
  assert.equal(top(find(app, 'Welcome back to the shop')), 'src/screens/Home.tsx:2');
  assert.equal(find(app, 'Review your order', 'Pay $12.00 now').candidates[0].file, 'src/screens/Checkout.tsx');
});

test('a screen made of parts wins over each part', () => {
  const part = (name, text) => `struct ${name}: View {\n  var body: some View { Text("${text}") }\n}`;
  const app = {
    'Header.swift': part('ProfileHeader', 'Member since spring'),
    'Badges.swift': part('BadgeList', 'Badges you have earned'),
    'Friends.swift': part('FriendList', 'People you may know'),
    'ProfileView.swift': 'struct ProfileView: View {\n  var body: some View {\n    ProfileHeader()\n    BadgeList()\n    FriendList()\n  }\n}',
  };
  const answer = find(app, 'Member since spring', 'Badges you have earned', 'People you may know');
  assert.equal(answer.candidates[0].file, 'ProfileView.swift');
  assert.equal(answer.candidates[0].proof.length, 3);
});

test('previews and mocks do not win over the screen', () => {
  const app = {
    'Mocks/MockUser.swift': 'let name = "Ada Lovelace"\nlet title = "Edit your profile"',
    'EditView.swift': 'struct EditView: View {\n  var body: some View { Text("Edit your profile") }\n}',
  };
  assert.equal(find(app, 'Ada Lovelace', 'Edit your profile').candidates[0].file, 'EditView.swift');
});

const screen = (name, ...texts) => `struct ${name}: View {\n  var body: some View {\n${texts.map((t) => `    Text("${t}")`).join('\n')}\n  }\n}`;

test('XAML, format strings in code, i18next namespaces', () => {
  assert.equal(top(find({ 'Views/MainPage.xaml': '<ContentPage>\n<Label Text="Welcome to the family planner"/>\n</ContentPage>' }, 'Welcome to the family planner')), 'Views/MainPage.xaml:2');
  assert.equal(top(find({ 'A.java': 'class A extends Activity {\n  void f() { t.setText(String.format("Welcome back, %s", name)); }\n}' }, 'Welcome back, Alexander')), 'A.java:2');
  const tables = { 'src/locales/en/checkout.json': '{"title":"Review your order before paying"}', 'src/locales/en/home.json': '{"title":"Welcome back to the shop"}' };
  const app = {
    ...tables,
    'src/Checkout.tsx': "export const Checkout = () => <h1>{t('checkout:title')}</h1>;",
    'src/Home.tsx': "export const Home = () => {\n  const { t } = useTranslation('home');\n  return <h1>{t('title')}</h1>;\n};",
  };
  const order = find(app, 'Review your order before paying');
  assert.deepEqual(order.candidates.map((c) => c.file), ['src/Checkout.tsx']);
  assert.equal(order.places[0].key, 'checkout.title');
  assert.equal(top(find(app, 'Welcome back to the shop')), 'src/Home.tsx:3');
});

test('keys as they are really written: namespaces with another name, templates, of(context)', () => {
  const tabs = { 'src/i18n/en/screens/tabs.json': '{"push":{"follow":{"heading":"Somebody follows you"},"boost":{"heading":"Your post was shared"}},"me":{"name":"Change your name"}}' };
  assert.equal(top(find({ ...tabs, 'src/Me.tsx': "export const Me = () => <Row title={t('screenTabs:me.name')} />;" }, 'Change your name')), 'src/Me.tsx:1');
  const push = find({ ...tabs, 'src/Push.tsx': 'export const Push = () => types.map((type) => <Row title={t(`screenTabs:push.${type}.heading`)} />);' }, 'Somebody follows you', 'Your post was shared');
  assert.deepEqual(push.places.map((p) => p.key), ['push.follow.heading', 'push.boost.heading']);
  const flutter = {
    'lib/l10n/app_en.arb': '{"save":"Water them now","skip":"Not this morning"}',
    'lib/home.dart': 'class Home extends StatelessWidget {\n  Widget build(BuildContext context) => Column(children: [\n    Text(AppLocalizations.of(\n context,\n )!.save),\n    Text(S.of(context).skip),\n  ]);\n}',
  };
  assert.deepEqual(find(flutter, 'Water them now', 'Not this morning').places.map((p) => p.line), [3, 6]);
  const ignite = { 'app/i18n/en.ts': "export default { home: { title: 'Good morning, gardener' } }", 'app/HomeScreen.tsx': 'export const HomeScreen = () => <Text tx="home.title" />;' };
  assert.equal(top(find(ignite, 'Good morning, gardener')), 'app/HomeScreen.tsx:1');
});

test('a list with twenty rows from one line of code is one clue', () => {
  const app = { 'Row.swift': 'struct Row: View {\n  var body: some View { Text("\\(n) posts from \\(m) people") }\n}' };
  const answer = find(app, '470 posts from 124 people', '217 posts from 180 people', '111 posts from 73 people');
  assert.equal(answer.candidates[0].texts, 1);
  assert.equal(answer.places.length, 3);
});

test('a key inside a call with a modifier after it', () => {
  const app = {
    'en.lproj/Localizable.strings': '"saveEverything" = "Save all of it";\n"dropEverything" = "Throw all of it away";',
    'SaveView.swift': 'struct SaveView: View {\n  var body: some View {\n    Text(Localizations.saveEverything).font(.body)\n    Text(Localizations.dropEverything)\n      .font(.body)\n  }\n}',
  };
  assert.deepEqual(find(app, 'Save all of it', 'Throw all of it away').places.map((p) => p.line), [3, 4]);
});

test('the path in an import is no text', () => {
  const app = {
    'src/Tabs.tsx': "import Reminders from './Reminders';\nimport './Profile';\nexport const Tabs = () => <Nav a={Reminders} />;",
    'src/Other.tsx': 'export const Other = () => <h1>Reminders</h1>;',
  };
  assert.equal(top(find(app, 'Reminders')), 'src/Other.tsx:1');
});

test('names of fields with the same letters do not hide the text on the screen', () => {
  const app = { 'Api/User.swift': 'enum CodingKeys: String, CodingKey { case name = "name"; case email = "email" }', 'ProfileView.swift': screen('ProfileView', 'Name', 'Email') };
  const answer = find(app, 'Name', 'Email');
  assert.equal(answer.candidates[0].file, 'ProfileView.swift');
  assert.deepEqual(answer.candidates[0].proof.map((p) => p.line).sort(), [3, 4]);
});

test('folders that only look like Android variants, comments that name a part, types with the same name', () => {
  const app = {
    'src/menu/index.tsx': 'export const Menu = () => <li>First things first</li>;',
    'src/menu-item/index.tsx': 'export const MenuItem = () => <li>Open the command palette</li>;',
    'src/Other.tsx': '// see MenuItem\nexport const Other = () => <b>Something else</b>;',
  };
  assert.deepEqual(find(app, 'Open the command palette').candidates.map((c) => c.file), ['src/menu-item/index.tsx']);
  const twice = {
    'Phone/Header.swift': screen('Header', 'Sleep well tonight'),
    'Phone/Home.swift': 'struct Home: View {\n  var body: some View { Header() }\n}',
    'Watch/Header.swift': screen('Header', 'Time to stand up'),
    'Watch/Home.swift': 'struct Home: View {\n  var body: some View { Header() }\n}',
  };
  assert.deepEqual(find(twice, 'Time to stand up').candidates.map((c) => c.file), ['Watch/Header.swift', 'Watch/Home.swift']);
});

test('a picture of another app is not found', () => {
  const app = { 'A.swift': 'struct A: View {\n  var body: some View { Text("Edit your profile") }\n}' };
  const answer = find(app, 'Quarterly revenue report', 'Export as spreadsheet');
  assert.equal(answer.verdict, 'none');
  assert.deepEqual(answer.candidates, []);
  assert.equal(find(app).verdict, 'none');
});
