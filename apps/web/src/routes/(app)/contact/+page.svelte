<script lang="ts">
  import { contactEmail, contactTitle, privacy } from "#lib/legal/documents.ts";
  import LegalArticle from "#lib/legal/LegalArticle.svelte";
</script>

<LegalArticle title={contactTitle}>
  <p>
    TetraBoard へのお問い合わせは、メールで <a href="mailto:{contactEmail}">{contactEmail}</a> へお送りください。
  </p>
  <p>不具合のご報告、個人情報の取扱いのご相談、アカウントの削除のご依頼などを受け付けています。</p>
  <h2>書いていただきたいこと</h2>
  <ul>
    <li>お問い合わせの内容</li>
    <li>対象の対局やルームの URL（あれば）</li>
    <li>
      ログインしているか、ゲストか。ログインしている場合は使っている手段（Google・Discord・X）と表示名・@ID
    </li>
    <li>不具合のときは、使っている端末とブラウザ、起きたときの手順</li>
  </ul>
  <p>
    返信には数日かかる場合があります。パスワードやログインに使うサービスの認証の情報は、送らないでください。
  </p>
  <p>個人情報の扱いは、<a href={privacy.path}>{privacy.title}</a>をご覧ください。</p>
</LegalArticle>
