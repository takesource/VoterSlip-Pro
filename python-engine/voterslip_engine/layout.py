from dataclasses import dataclass

GRID_MAP = {
    1: (1, 1),
    2: (1, 2),
    4: (2, 2),
    6: (2, 3),
    8: (2, 4),
    10: (2, 5),
}

@dataclass
class GridLayout:
    cols: int
    rows: int
    cell_w: float
    cell_h: float
    margin_x: float
    margin_y: float
    gap_x: float
    gap_y: float

def compute_auto_grid(
    page_w: float, page_h: float, per_page: int, margin: float = 16.0,
    gap: float = 7.0, preferred_aspect: float | None = None
) -> GridLayout:
    cols, rows = GRID_MAP.get(per_page, (2, 2))
    if preferred_aspect and preferred_aspect > 0 and per_page > 0:
        choices = [
            (candidate_cols, per_page // candidate_cols)
            for candidate_cols in range(1, per_page + 1)
            if per_page % candidate_cols == 0
        ]
        cols, rows = min(
            choices,
            key=lambda shape: abs(
                ((page_w - 2 * margin - (shape[0] - 1) * gap) / shape[0])
                / ((page_h - 2 * margin - (shape[1] - 1) * gap) / shape[1])
                - preferred_aspect
            )
        )
    usable_w = page_w - 2 * margin - (cols - 1) * gap
    usable_h = page_h - 2 * margin - (rows - 1) * gap
    return GridLayout(
        cols=cols, rows=rows,
        cell_w=usable_w / cols, cell_h=usable_h / rows,
        margin_x=margin, margin_y=margin, gap_x=gap, gap_y=gap
    )


def compute_cut_stack_print_indices(total_crops: int, per_page: int) -> list[int]:
    """Return crop indexes in page-major Cut & Stack print position order.

    For 870 crops at 6-up, this produces 145 output pages.  Page 1 contains
    rows 1, 146, 291, 436, 581 and 726; page 2 contains 2, 147, 292, etc.
    """
    total_crops = max(0, int(total_crops))
    per_page = int(per_page)
    if per_page <= 0:
        raise ValueError("per_page must be positive")
    output_pages = (total_crops + per_page - 1) // per_page
    bundle_pages = (total_crops + per_page - 1) // per_page
    order = []
    for page_index in range(output_pages):
        for bundle_index in range(per_page):
            crop_index = bundle_index * bundle_pages + page_index
            if crop_index < total_crops:
                order.append(crop_index)
    return order
