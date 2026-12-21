from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from persona.context.knowledge import Index


def demo_index() -> Index:
    from persona.context.knowledge import Index

    return Index(
        {
            "pages": [
                [
                    1,
                    11,
                    "Структура регистра накопления\nВ регистре накопления измерения склад и товар определяют разрез учёта. В итогах хранится количество товара по этим измерениям.",
                ],
                [
                    2,
                    22,
                    "Регистры расчёта\nВ регистре расчёта фактический период действия оклада зависит от пересечения с периодом больничного. При необходимости база поступает по заданным в настройках правилам.",
                ],
            ]
        }
    )
