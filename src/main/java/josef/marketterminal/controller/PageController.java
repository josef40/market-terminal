package josef.marketterminal.controller;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
public class PageController {

    @GetMapping("/{symbol:^(?!api$|index\\.html$)(?!.*\\.(?:css|js|html|svg|png|ico|json|map|txt)$)[A-Za-z0-9.-]{1,12}$}")
    public String symbolPage() {
        return "forward:/index.html";
    }
}
