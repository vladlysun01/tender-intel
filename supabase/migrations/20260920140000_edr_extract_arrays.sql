-- Засновники/бенефіціари/підписанти зберігались одним рядком через "; " —
-- той самий роздільник, що і МІЖ окремими записами, і ВСЕРЕДИНІ одного
-- запису (ім'я; громадянство: X; розмір частки - Y), тому межі між
-- засновниками ставали нерозрізнювані (знайдено користувачем 2026-09-20
-- на скріні: "Постреленко ...; Рубанка ...; Гончаров ..." суцільним
-- текстом). Замість рядка — масив, по одному запису на елемент, як і
-- прийшло з <FOUNDER>/<BENEFICIARY>/<SIGNER> у джерелі.
alter table edr_extract
  alter column founders type text[] using case when founders is null then null else string_to_array(founders, '; ') end,
  alter column beneficiaries type text[] using case when beneficiaries is null then null else string_to_array(beneficiaries, '; ') end,
  alter column director_name type text[] using case when director_name is null then null else string_to_array(director_name, '; ') end;
