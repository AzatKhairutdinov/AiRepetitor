
  it("lines a column up to the right when it asks to", () => {
    const rows = [{ id: "1", name: "Один" }];
    const right = [{ ...columns[0]!, align: "right" as const }];
    const aligned = html(
      <DataTable columns={right} rows={rows} rowKey={(r) => r.id} empty="Нет" />,
    );
    const plain = html(
      <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} empty="Нет" />,
    );
    expect(aligned.match(/text-right/g)).toHaveLength(2);
    expect(plain).not.toContain("text-right");
  });
});

describe("ListPage", () => {
  it("shows the header, the toolbar and the list", () => {
    const out = html(
      <ListPage title="Материалы" toolbar={<u>Поиск</u>}>
        список
      </ListPage>,
    );
    expect(out).toContain("<main");
    expect(out).toContain("Материалы");
    expect(out).toContain("<u>Поиск</u>");
    expect(out).toContain("список");
  });
});

describe("DetailPage", () => {
  it("shows the header, the status, the sections and the side column", () => {
    const out = html(
      <DetailPage title="Материал" status={<u>Готов</u>} aside={<s>Рядом</s>}>
        тело
      </DetailPage>,
    );
    expect(out).toContain("<main");
    expect(out).toContain("Материал");
    expect(out).toContain("<u>Готов</u>");
    expect(out).toContain("тело");
    expect(out).toContain("<aside");
    expect(out).toContain("<s>Рядом</s>");
  });

  it("has no side column when it has none", () => {
    expect(html(<DetailPage title="Материал">тело</DetailPage>)).not.toContain("<aside");
  });
});
